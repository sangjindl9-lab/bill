import type { NextRequest } from "next/server";
import { ZodError, z } from "zod";
import { fail, ok, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { badRequest, paymentRequired, unauthorized } from "@/lib/security/errors";
import { createProject } from "@/lib/services/projectService";

import { getStorage } from "@/lib/storage";
import { currentUser } from "@/lib/auth/cookies";
import { planOverview } from "@/lib/plans/service";
import { hasUsedTrial, isTrialConsumed, recordTrialUse, trialSignals, withDeviceCookie } from "@/lib/security/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().max(120).optional(),
  templateId: z.enum(["living", "fashion", "digital"]),
  channelPresetId: z.enum(["naver_smartstore", "coupang", "custom"]),
});

export async function GET(request: NextRequest) {
  try {
    const ownerKey = resolveOwnerKey(repos(), request);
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
    const member = currentUser(store, request);
    // 비로그인 생성은 받지 않는다. 이메일 인증(또는 Google)으로 가입한 회원만 무료 1건을 쓸 수 있다.
    if (!member) {
      throw unauthorized(
        "로그인 및 이메일 인증을 마친 회원만 상세페이지를 만들 수 있습니다.",
        "login_required",
      );
    }

    const signals = trialSignals(request);
    const usage = planOverview(store, member.ownerKey, new Date(), {
      trialConsumed: isTrialConsumed(store, member.ownerKey) || hasUsedTrial(store, signals),
    }).usage;
    if (usage.remaining <= 0) {
      if (usage.limit === 0 && usage.trialConsumed) {
        throw paymentRequired(
          "무료 체험은 같은 기기·IP에서 1회만 제공됩니다. 유료 요금제로 전환하면 바로 만들 수 있습니다.",
          "trial_already_used",
        );
      }
      throw paymentRequired(
        `이번 달 포함 건수(${usage.limit}건)를 모두 사용했습니다. 요금제를 올리거나 사용권을 충전하면 계속 만들 수 있습니다.`,
      );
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
      ownerKey: member.ownerKey,
      title: parsed.title ?? "",
      templateId: parsed.templateId,
      channelPresetId: parsed.channelPresetId,
      files: buffers,
    });

    const response = ok({ project }, { status: 201 });
    // 이 기기·IP 에서 무료 체험을 썼다는 기록(다음 계정의 무료 1건을 막는다).
    recordTrialUse(store, withDeviceCookie(response, request, signals));
    return response;
  } catch (error) {
    return fail(error);
  }
}
