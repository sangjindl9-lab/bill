import type { NextRequest } from "next/server";
import { ZodError, z } from "zod";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { badRequest } from "@/lib/security/errors";
import { readOwner } from "@/lib/security/session";
import { createProject } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";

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
    const { ownerKey, shouldSetCookie } = ownerFrom(request);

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

    const project = await createProject(repos(), getStorage(), {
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
