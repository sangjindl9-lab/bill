import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { config } from "@/lib/config";
import { createBlock } from "@/lib/domain/blocks";
import { getTemplate } from "@/lib/domain/templates";
import {
  MAX_BANNER_BYTES,
  MAX_BANNERS,
  type BannerPosition,
  type FixedBanner,
} from "@/lib/domain/banners";
import type { AnyBlock, Photo, Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { HttpError, badRequest, notFound, unprocessable } from "@/lib/security/errors";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";

/**
 * 고정 배너 보관함과 프로젝트 첨부.
 * - 보관함: 쇼핑몰 공통 이미지(이벤트·공지·배송 안내 등)를 한 번 올려 둔다.
 * - 첨부: 프로젝트에 이미지를 복사하고 `banner` 블록을 상단/하단에 넣는다.
 *   (프로젝트마다 사본을 두므로 나중에 보관함에서 지워도 이미 만든 페이지는 그대로 남는다)
 */

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function extOf(mime: string): string {
  return EXT_BY_MIME[mime] ?? "jpg";
}

export interface SaveBannerInput {
  ownerKey: string;
  name: string;
  position: BannerPosition;
  autoAttach: boolean;
  buffer: Buffer;
  mime: string;
}

export async function saveBanner(
  repos: Repositories,
  storage: FileStorage,
  input: SaveBannerInput,
): Promise<FixedBanner> {
  if (input.buffer.byteLength > MAX_BANNER_BYTES) {
    throw unprocessable(`배너 한 장은 ${Math.round(MAX_BANNER_BYTES / 1024 / 1024)}MB 이하만 올릴 수 있습니다.`, "banner_too_large");
  }
  const existing = repos.banners.listByOwner(input.ownerKey);
  if (existing.length >= MAX_BANNERS) {
    throw unprocessable(`고정 배너는 ${MAX_BANNERS}개까지 저장할 수 있습니다.`, "banner_limit");
  }

  let normalized: Buffer;
  let width = 0;
  let height = 0;
  let detectedMime = "";
  try {
    const image = sharp(input.buffer, { failOn: "error" }).rotate();
    const meta = await image.metadata();
    detectedMime = meta.format === "png" ? "image/png" : meta.format === "webp" ? "image/webp" : meta.format === "jpeg" ? "image/jpeg" : "";
    if (!detectedMime) throw badRequest("배너 이미지는 JPG·PNG·WEBP 만 올릴 수 있습니다.");
    width = meta.width ?? 0;
    height = meta.height ?? 0;
    if (width < 100 || height < 40) {
      throw badRequest("배너 이미지가 너무 작습니다. 가로 600px 이상을 권장합니다.");
    }
    // 배너는 페이지 폭에 꽉 차게 들어가므로 폭만 맞추고 비율은 유지한다.
    const target = Math.min(config.generatedImageWidth * 2, 1800);
    normalized = await sharp(input.buffer, { failOn: "error" })
      .rotate()
      .resize({ width: Math.min(width, target), withoutEnlargement: true })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
    const outMeta = await sharp(normalized).metadata();
    width = outMeta.width ?? width;
    height = outMeta.height ?? height;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw badRequest("배너 이미지를 읽지 못했습니다. 다른 파일로 올려 주세요.");
  }

  void detectedMime;
  const id = randomUUID();
  const mime = "image/jpeg";
  await storage.put(storageKeys.banner(input.ownerKey, id, "jpg"), normalized);

  const timestamp = new Date().toISOString();
  const banner: FixedBanner = {
    id,
    ownerKey: input.ownerKey,
    name: input.name.trim().slice(0, 60) || "고정 배너",
    position: input.position,
    autoAttach: input.autoAttach,
    orderIndex: existing.length,
    mime,
    width,
    height,
    bytes: normalized.byteLength,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  repos.banners.create(banner);
  return banner;
}

export async function removeBanner(
  repos: Repositories,
  storage: FileStorage,
  ownerKey: string,
  id: string,
): Promise<void> {
  const banner = repos.banners.get(ownerKey, id);
  if (!banner) throw notFound("고정 배너를 찾을 수 없습니다.");
  repos.banners.remove(ownerKey, id);
  await storage.remove(storageKeys.banner(ownerKey, id, extOf(banner.mime)));
}

export async function readBannerFile(
  repos: Repositories,
  storage: FileStorage,
  ownerKey: string,
  id: string,
): Promise<{ buffer: Buffer; mime: string }> {
  const banner = repos.banners.get(ownerKey, id);
  if (!banner) throw notFound("고정 배너를 찾을 수 없습니다.");
  const key = storageKeys.banner(ownerKey, id, extOf(banner.mime));
  if (!storage.exists(key)) throw notFound("배너 이미지 파일이 없습니다.");
  return { buffer: await storage.get(key), mime: banner.mime };
}

/** 배너 블록이 상단 → 일반 → 하단 순서가 되도록 orderIndex 를 다시 매긴다. */
export function arrangeBlocks(blocks: AnyBlock[]): AnyBlock[] {
  const rank = (block: AnyBlock) => {
    if (block.type !== "banner") return 1;
    return (block.data as { position?: string }).position === "top" ? 0 : 2;
  };
  return [...blocks]
    .map((block, index) => ({ block, index }))
    .sort((a, b) => rank(a.block) - rank(b.block) || a.block.orderIndex - b.block.orderIndex || a.index - b.index)
    .map(({ block }, index) => ({ ...block, orderIndex: index }) as AnyBlock);
}

export interface AttachResult {
  block: AnyBlock;
  photo: Photo;
}

/**
 * 보관함의 배너를 프로젝트에 붙인다.
 * 이미 같은 배너가 붙어 있으면 새로 만들지 않고 그 블록을 돌려준다.
 */
export async function attachBanner(
  repos: Repositories,
  storage: FileStorage,
  project: Project,
  banner: FixedBanner,
  position?: BannerPosition,
): Promise<AttachResult> {
  const existing = repos.blocks.list(project.id).find((block) => {
    if (block.type !== "banner") return false;
    return (block.data as { bannerId?: string }).bannerId === banner.id;
  });
  if (existing) {
    const photo = repos.photos.list(project.id).find((item) => item.id === (existing.data as { imagePhotoId?: string }).imagePhotoId);
    if (photo) return { block: existing, photo };
  }

  const key = storageKeys.banner(banner.ownerKey, banner.id, extOf(banner.mime));
  if (!storage.exists(key)) throw notFound("배너 이미지 파일이 없습니다. 보관함에서 다시 올려 주세요.");
  const buffer = await storage.get(key);

  const photoId = randomUUID();
  await storage.put(storageKeys.original(project.id, photoId, "jpg"), buffer);
  const photos = repos.photos.list(project.id);
  const maxOrder = photos.reduce((max, photo) => Math.max(max, photo.orderIndex), 0);
  const photo: Photo = {
    id: photoId,
    projectId: project.id,
    originalName: `${banner.name}.jpg`,
    mime: "image/jpeg",
    width: banner.width,
    height: banner.height,
    bytes: buffer.byteLength,
    role: "banner",
    roleSource: "user",
    warnings: [],
    orderIndex: maxOrder + 1,
    createdAt: new Date().toISOString(),
  };
  repos.photos.insert(photo);

  const target = position ?? banner.position;
  const blocks = repos.blocks.list(project.id);
  const template = getTemplate(project.templateId);
  const block = createBlock("banner", template, blocks.length);
  block.id = randomUUID();
  block.projectId = project.id;
  block.data = {
    imagePhotoId: photoId,
    name: banner.name,
    linkUrl: "",
    position: target,
    bannerId: banner.id,
  } as unknown as AnyBlock["data"];
  block.style = { ...block.style, paddingY: 0, backgroundColor: "#ffffff" };
  repos.blocks.insert(block);
  reindexBlocks(repos, project.id);

  const fresh = repos.blocks.get(project.id, block.id) ?? block;
  return { block: fresh, photo };
}

/** 블록 순서를 다시 매긴다 (상단 배너 → 본문 → 하단 배너). */
export function reindexBlocks(repos: Repositories, projectId: string): void {
  const ordered = arrangeBlocks(repos.blocks.list(projectId));
  for (const block of ordered) {
    const current = repos.blocks.get(projectId, block.id);
    if (!current || current.orderIndex === block.orderIndex) continue;
    repos.blocks.update(projectId, block.id, { orderIndex: block.orderIndex });
  }
}

/** 새 프로젝트에 자동 첨부 ON 배너를 붙인다. */
export async function autoAttachBanners(
  repos: Repositories,
  storage: FileStorage,
  project: Project,
): Promise<AnyBlock[]> {
  const banners = repos.banners.listByOwner(project.ownerKey).filter((banner) => banner.autoAttach);
  const attached: AnyBlock[] = [];
  for (const banner of banners) {
    try {
      const result = await attachBanner(repos, storage, project, banner);
      attached.push(result.block);
    } catch {
      // 배너 하나가 실패해도 프로젝트 생성은 계속한다.
    }
  }
  return attached;
}

/**
 * AI 초안이 블록을 전부 새로 만들 때, 이미 붙어 있던 고정 배너를 유지한다.
 * (새 블록은 orderIndex 0..N 으로 들어오므로 arrangeBlocks 로 다시 매긴다)
 */
export function keepBannerBlocks(
  repos: Repositories,
  project: Project,
  generated: AnyBlock[],
): AnyBlock[] {
  const banners = repos.blocks
    .list(project.id)
    .filter((block) => block.type === "banner")
    .map((block) => ({
      ...block,
      id: randomUUID(),
      projectId: project.id,
      updatedAt: new Date().toISOString(),
    }));
  return arrangeBlocks([...generated, ...banners]);
}

export function bannerFileUrl(projectId: string, photoId: string): string {
  return `/api/projects/${projectId}/files/photos/${photoId}`;
}
