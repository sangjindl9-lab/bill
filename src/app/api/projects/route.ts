import type { NextRequest } from "next/server";
import { ZodError, z } from "zod";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { badRequest, paymentRequired } from "@/lib/security/errors";
import { readOwner } from "@/lib/security/session";
import { createProject } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";
import { currentUser } from "@/lib/auth/cookies";
import { planOverview } from "@/lib/plans/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().max(120).optional(),
  templateId: z.enum(["living", "fashion", "digital"]),
  channelPresetId: z.enum(["naver_smartstore", "coupang", "custom"]),
});

export async function GET(request: NextRequest) {
  try {
    const ownerKey = readOwner(request);
    if (!ownerKey) return ok({ projects: [] });
    const store = repos();
    const projects = store.projects.listByOwner(ownerKey).map((project) => {
      const photos = store.photos.list(project.id);
      // 작업실 카드 썸네일: 대표컷 → 첫 사진 순. 없으면 null (화면에서 자리 표시)
      const cover = photos.find((photo) => photo.role === "hero") ?? photos[0] ?? null;
      return {
        ...project,
        photoCount: photos.length,
        coverUrl: cover ? `/api/projects/${project.id}/files/photos/${cover.id}` : null,
      };
    });
    return ok({ projects });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const store = repos();
    const { ownerKey: guestOwnerKey, shouldSetCookie } = ownerFrom(request);
    // 로그인한 회원이면 항상 계정 소유자 키로 만든다(사용량·크레딧이 계정에 잡히도록).
    const member = currentUser(store, request);
    const ownerKey = member ? member.ownerKey : guestOwnerKey;

    if (member) {
      const usage = planOverview(store, member.ownerKey).usage;
      if (usage.remaining <= 0) {
        throw paymentRequired(
          `이번 달 포함 건수(${usage.limit}건)를 모두 사용했습니다. 요금제를 올리거나 사용권을 충전하면 계속 만들 수 있습니다.`,
        );
      }
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest("사진과 함께 multipart/form-data 로 요청해 주세요.");
    }

    let parsed: z.infer<typeof createSchema>;
    try {
      parsed = createSchema.parse({
        title: typeof form.get("title") === "string" ? String(form.get("title")) : undefined,
        templateId: form.get("templateId") ?? "living",
        channelPresetId: form.get("channelPresetId") ?? "naver_smartstore",
      });
    } catch (error) {
      const issue = error instanceof ZodError ? error.issues[0] : null;
      throw badRequest(issue ? `${issue.path.join(".")}: ${issue.message}` : "입력값을 확인해 주세요.");
    }

    const files = form
      .getAll("photos")
      .filter((value): value is File => value instanceof File && value.size > 0);

    const buffers = await Promise.all(
      files.map(async (file) => ({ name: file.name, buffer: Buffer.from(await file.arrayBuffer()) })),
    );

    const project = await createProject(store, getStorage(), {
      ownerKey,
      title: parsed.title ?? "",
      templateId: parsed.templateId,
      channelPresetId: parsed.channelPresetId,
      files: buffers,
    });

    const response = ok({ project }, { status: 201 });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
