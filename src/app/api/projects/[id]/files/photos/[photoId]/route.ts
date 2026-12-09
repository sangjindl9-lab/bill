import type { NextRequest } from "next/server";
import { fail, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { HttpError, notFound } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { getStorage, storageKeys } from "@/lib/storage";
import { assertExportAllowed } from "@/lib/plans/access";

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

    const asciiFallback = photo.originalName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "'");

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": mime,
        "cache-control": "private, max-age=0, no-store",
        "content-length": String(buffer.byteLength),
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
