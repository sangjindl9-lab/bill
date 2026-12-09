import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { makeMotionGif, type MotionOptions } from "@/lib/photos/motion";
import { renderFullPagePng } from "@/lib/render/browser";
import { renderThumbnailHtml } from "@/lib/render/thumbnail";
import { storageKeys, type FileStorage } from "@/lib/storage";
import type { Photo, Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { badRequest, notFound, unprocessable } from "@/lib/security/errors";

function extensionOf(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "jpg";
}

async function loadPhoto(storage: FileStorage, projectId: string, photo: Photo): Promise<Buffer> {
  const buffer = await storage.get(storageKeys.original(projectId, photo.id, extensionOf(photo.mime)));
  if (!buffer) throw notFound("사진 파일이 없습니다.");
  return buffer;
}

function insertGeneratedPhoto(
  repos: Repositories,
  project: Project,
  input: { name: string; mime: string; width: number; height: number; bytes: number; role: Photo["role"]; aiCutKind: string; provider: string },
): Photo {
  const existing = repos.photos.list(project.id);
  const photo: Photo = {
    id: randomUUID(),
    projectId: project.id,
    originalName: input.name,
    mime: input.mime,
    width: input.width,
    height: input.height,
    bytes: input.bytes,
    role: input.role,
    roleSource: "ai",
    warnings: [],
    orderIndex: existing.length,
    createdAt: new Date().toISOString(),
    provider: input.provider,
    sourcePhotoId: null,
    aiCutKind: input.aiCutKind,
  };
  repos.photos.insert(photo);
  return photo;
}

/** 선택한 사진으로 움직이는 GIF를 만든다. 추가 AI 비용 0원(서버 CPU만 사용). */
export async function createMotionGif(
  repos: Repositories,
  storage: FileStorage,
  project: Project,
  photoIds: string[],
  options: MotionOptions = {},
): Promise<{ photo: Photo; frames: number; width: number; height: number }> {
  const photos = repos.photos.list(project.id);
  const picked = (photoIds.length > 0 ? photos.filter((photo) => photoIds.includes(photo.id)) : photos.filter((photo) => photo.role !== "hero" && photo.role !== "banner").slice(0, 2));
  if (picked.length === 0) throw badRequest("GIF로 만들 사진을 선택해 주세요.");
  if (picked.length > 4) throw badRequest("GIF는 사진 4장까지 묶을 수 있습니다.");

  const buffers: Buffer[] = [];
  for (const photo of picked) buffers.push(await loadPhoto(storage, project.id, photo));

  const result = await makeMotionGif(buffers, options);
  if (result.byteLength > 15 * 1024 * 1024) throw unprocessable("GIF 파일이 15MB를 넘습니다. 폭이나 프레임 수를 줄여 주세요.", "gif_too_large");

  const photoId = randomUUID();
  const key = storageKeys.original(project.id, photoId, "gif");
  await storage.put(key, result.buffer);

  const photo: Photo = {
    id: photoId,
    projectId: project.id,
    originalName: `움직이는 GIF ${result.width}×${result.height}.gif`,
    mime: "image/gif",
    width: result.width,
    height: result.height,
    bytes: result.byteLength,
    role: "usage",
    roleSource: "ai",
    warnings: [],
    orderIndex: repos.photos.list(project.id).length,
    createdAt: new Date().toISOString(),
    provider: "local_sharp_gif",
    sourcePhotoId: picked[0].id,
    aiCutKind: "gif",
  };
  repos.photos.insert(photo);
  return { photo, frames: result.frames, width: result.width, height: result.height };
}

/** 1000×1000 대표 썸네일을 만든다. Chromium 렌더로 한글 카피가 깨지지 않는다. */
export async function createThumbnail(
  repos: Repositories,
  storage: FileStorage,
  project: Project,
  input: { photoId?: string | null; badge?: string; headline?: string },
): Promise<Photo> {
  const photos = repos.photos.list(project.id);
  const photo =
    (input.photoId ? photos.find((item) => item.id === input.photoId) : null) ??
    photos.find((item) => item.role === "hero") ??
    photos[0];
  if (!photo) throw badRequest("썸네일로 만들 사진이 없습니다.");

  const buffer = await loadPhoto(storage, project.id, photo);
  const jpeg = await sharp(buffer).rotate().resize({ width: 1200, height: 1200, fit: "inside" }).jpeg({ quality: 90 }).toBuffer();
  const dataUri = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const headlineFact = project.title;

  const html = renderThumbnailHtml({
    imageSrc: dataUri,
    productTitle: headlineFact,
    badge: input.badge ?? "BEST",
    headline: input.headline ?? headlineFact,
    palette: project.palette ?? null,
  });
  const png = await renderFullPagePng(html, 1000);
  const square = await sharp(png).resize(1000, 1000, { fit: "cover", position: "centre" }).png().toBuffer();

  const photoId = randomUUID();
  await storage.put(storageKeys.original(project.id, photoId, "png"), square);

  return (() => {
    const existing = repos.photos.list(project.id);
    const created: Photo = {
      id: photoId,
      projectId: project.id,
      originalName: "대표 썸네일 1000×1000.png",
      mime: "image/png",
      width: 1000,
      height: 1000,
      bytes: square.byteLength,
      role: "hero",
      roleSource: "ai",
      warnings: [],
      orderIndex: existing.length,
      createdAt: new Date().toISOString(),
      provider: "local_render_thumbnail",
      sourcePhotoId: photo.id,
      aiCutKind: "thumbnail",
    };
    repos.photos.insert(created);
    return created;
  })();
}

/** 참고 이미지 색감을 프로젝트와 블록 스타일에 적용한다. */
export function applyPalette(repos: Repositories, project: Project, palette: NonNullable<Project["palette"]>): void {
  repos.projects.update(project.id, { palette });
  const blocks = repos.blocks.list(project.id);
  blocks.forEach((block, index) => {
    const light = index % 2 === 0;
    repos.blocks.update(project.id, block.id, {
      style: {
        ...block.style,
        backgroundColor: light ? palette.background : "#ffffff",
        textColor: palette.text,
        accentColor: palette.primary,
      },
    });
  });
}

export function mimeExtension(mime: string): string {
  return extensionOf(mime);
}

export { loadPhoto, insertGeneratedPhoto };
