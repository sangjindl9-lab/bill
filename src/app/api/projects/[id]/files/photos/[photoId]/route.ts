import type { NextRequest } from "next/server";
import { fail, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { HttpError, notFound } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { getStorage, storageKeys } from "@/lib/storage";
import { assertExportAllowed, exportAllowedFor } from "@/lib/plans/access";
import { planOverview } from "@/lib/plans/service";
import { watermarkImage } from "@/lib/plans/watermark";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; photoId: string }> },
) {
  try {
    const { id, photoId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const photo = store.photos.get(project.id, photoId);
    if (!photo) throw notFound("사진을 찾지 못했습니다.");

    // 화면 표시(인라인)는 허용하고, 파일로 내려받기(?download=1)만 유료 요금제로 제한한다.
    const download = request.nextUrl.searchParams.get("download") === "1";
    if (download) assertExportAllowed(store, project.ownerKey);

    const derivativeId = request.nextUrl.searchParams.get("derivative");
    const storage = getStorage();
    let buffer: Buffer;
    let mime = photo.mime;
    let ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : photo.mime === "image/gif" ? "gif" : "jpg";

    if (derivativeId) {
      const derivative = store.derivatives
        .list(project.id)
        .find((item) => item.id === derivativeId && item.photoId === photo.id);
      if (!derivative) throw notFound("파생본을 찾지 못했습니다.");
      buffer = await storage.get(storageKeys.derivative(project.id, derivative.id));
      mime = "image/png";
      ext = "png";
    } else {
      buffer = await storage.get(storageKeys.original(project.id, photo.id, ext));
    }

    if (!buffer) throw notFound("사진 파일이 없습니다.");
    if (!MIME[ext]) throw new HttpError(415, "지원하지 않는 이미지 형식입니다.");

    // 무료 체험에게는 AI 생성 컷·연출 컷을 서버에서 워터마크한 이미지로만 준다.
    // (?download=1 을 빼고 주소를 새 탭에 열어 원본을 저장하는 우회를 막는다)
    const isAiAsset = photo.roleSource === "ai" || Boolean(derivativeId);
    const freeTrial = !exportAllowedFor(planOverview(store, project.ownerKey));
    const shouldWatermark = freeTrial && isAiAsset && !project.isSample;
    if (shouldWatermark) {
      const marked = await watermarkImage(buffer, mime, {
        cacheKey: derivativeId ? `d:${derivativeId}` : `p:${photo.id}`,
      });
      buffer = marked.buffer;
      mime = marked.mime;
      ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    }

    const asciiFallback = photo.originalName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "'");

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": mime,
        "cache-control": "private, max-age=0, no-store",
        "content-length": String(buffer.byteLength),
        ...(shouldWatermark ? { "x-ndp-watermark": "free-trial" } : {}),
        ...(download
          ? {
              "content-disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(photo.originalName)}`,
            }
          : {}),
      },
    });
  } catch (error) {
    return fail(error);
  }
}
