import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import sharp from "sharp";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import { getTemplate } from "@/lib/domain/templates";
import { BLOCK_LABEL, type OutputRecord, type Photo, type Project, type ProjectBundle } from "@/lib/domain/types";
import { measureBlocks, renderBlocksPng, renderFullPagePng } from "@/lib/render/browser";
import { escapeHtml, renderDetailPageHtml } from "@/lib/render/html";
import { chunkForStitch, planPages, type BlockHeight } from "@/lib/render/paginate";
import type { Repositories } from "@/lib/repositories";
import { badRequest, conflict, unprocessable } from "@/lib/security/errors";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { loadBundle, snapshotOf } from "./projectService";

export interface ExportOptions {
  kind: OutputRecord["kind"];
  /** true 면 초안(워터마크) 출력. 판매용 출력은 승인 상태에서만 가능하다. */
  draft?: boolean;
  sectionBlockIds?: string[];
  maxHeight?: number | null;
  partialBlockIds?: string[];
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function exportProject(
  repos: Repositories,
  project: Project,
  options: ExportOptions,
  storage: FileStorage = getStorage(),
): Promise<OutputRecord> {
  const bundle = loadBundle(repos, project);
  const sale = !options.draft;
  const channel = getChannelPreset(project.channelPresetId);
  const template = getTemplate(project.templateId);

  if (sale) {
    if (project.status !== "approved" && project.status !== "downloaded") {
      throw conflict("판매용 출력은 검수 승인 후에만 만들 수 있습니다. 초안 출력은 지금도 가능합니다.", "not_approved");
    }
    if (bundle.review.blockingCount > 0) {
      throw unprocessable(
        `판매용 출력을 막는 검수 항목이 ${bundle.review.blockingCount}건 있습니다. 검수판에서 확인해 주세요.`,
        "review_blocked",
      );
    }
  }

  if (bundle.photos.length === 0) throw unprocessable("상품 사진이 없어 출력할 수 없습니다.");

  const visibleBlocks = bundle.blocks.filter((block) => block.visible);
  if (visibleBlocks.length === 0) throw unprocessable("출력할 블록이 없습니다.");

  assertPhotosPresent(bundle);

  const photoBuffers = await loadPhotoBuffers(storage, bundle.photos);
  const dataUris = new Map<string, string>();
  for (const [photoId, photo] of photoBuffers) {
    dataUris.set(photoId, `data:${photo.mime};base64,${photo.buffer.toString("base64")}`);
  }

  const watermark = sale ? false : true;
  const fullHtml = renderDetailPageHtml({
    productTitle: bundle.project.title,
    template,
    channel,
    blocks: bundle.blocks,
    photos: bundle.photos,
    facts: bundle.facts,
    brandKit: bundle.brandKit,
    imageSrc: (photoId) => dataUris.get(photoId) ?? null,
    watermark,
  });

  const width = channel.width;
  const heights = await measureBlocks(fullHtml, width);
  const overflow = heights.filter((item) => item.overflow);
  if (overflow.length > 0) {
    const labels = overflow
      .map((item) => BLOCK_LABEL[item.type as keyof typeof BLOCK_LABEL] ?? item.type)
      .join(", ");
    throw unprocessable(`글자 넘침이 감지된 블록이 있습니다: ${labels}. 블록 내용을 줄여 주세요.`, "text_overflow");
  }

  const version = repos.outputs.countFor(project.id) + 1;
  const versionLabel = `v${String(version).padStart(3, "0")}`;
  const baseName = buildBaseName(bundle, channel.id, versionLabel);
  const createdAt = new Date().toISOString();
  const maxHeight = options.maxHeight ?? channel.maxHeight;

  let buffer: Buffer;
  let filename: string;
  let kind = options.kind;
  let extra: Record<string, unknown> = {};

  switch (options.kind) {
    case "jpg":
    case "png": {
      const png = await renderStitched(fullHtml, width, heights);
      const image = options.kind === "jpg" ? await toJpeg(png, 92) : png;
      await assertWithinSize(image, channel.maxBytes, filenameFor(baseName, 1, options.kind));
      buffer = image;
      filename = filenameFor(baseName, 1, options.kind);
      break;
    }
    case "sections_zip": {
      const selected = options.sectionBlockIds?.length
        ? visibleBlocks.filter((block) => options.sectionBlockIds?.includes(block.id))
        : visibleBlocks;
      if (selected.length === 0) throw badRequest("내보낼 섹션을 선택해 주세요.");
      const images = await renderBlocksPng(fullHtml, width, selected.map((block) => block.id));
      const zip = new JSZip();
      const manifest: Record<string, unknown>[] = [];
      let sequence = 1;
      for (const block of selected) {
        const png = images.get(block.id);
        if (!png) continue;
        const jpg = await toJpeg(png, 92);
        const name = filenameFor(baseName, sequence, "jpg");
        zip.file(name, jpg);
        manifest.push({ file: name, blockId: block.id, type: block.type, label: BLOCK_LABEL[block.type] });
        sequence += 1;
      }
      zip.file("manifest.json", JSON.stringify({ project: bundle.project.title, channel: channel.id, version: versionLabel, blocks: manifest, createdAt }, null, 2));
      buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      filename = `${baseName}_sections.zip`;
      extra = { blocks: manifest };
      break;
    }
    case "split_zip": {
      const pages = planPages(heights, maxHeight);
      if (pages.some((page) => page.oversized)) {
        // 블록 하나가 채널 세로 상한보다 크다. 자르지 않고 단독 이미지로 두되 알린다.
        extra = { oversizedPages: pages.filter((page) => page.oversized).map((page) => page.blockIds) };
      }
      const zip = new JSZip();
      const manifest: Record<string, unknown>[] = [];
      let sequence = 1;
      for (const page of pages) {
        const pageHtml = renderDetailPageHtml({
          productTitle: bundle.project.title,
          template,
          channel,
          blocks: bundle.blocks,
          photos: bundle.photos,
          facts: bundle.facts,
          brandKit: bundle.brandKit,
          imageSrc: (photoId) => dataUris.get(photoId) ?? null,
          watermark,
          onlyBlockIds: page.blockIds,
        });
        const png = await renderFullPagePng(pageHtml, width);
        const jpg = await toJpeg(png, 90);
        const name = filenameFor(baseName, sequence, "jpg");
        await assertWithinSize(jpg, channel.maxBytes, name);
        zip.file(name, jpg);
        manifest.push({
          file: name,
          height: page.height,
          oversized: page.oversized,
          blocks: page.blockIds.map((blockId) => {
            const block = bundle.blocks.find((item) => item.id === blockId);
            return { id: blockId, type: block?.type ?? "unknown", label: block ? BLOCK_LABEL[block.type] : "" };
          }),
        });
        sequence += 1;
      }
      zip.file(
        "manifest.json",
        JSON.stringify(
          {
            project: bundle.project.title,
            channel: channel.id,
            version: versionLabel,
            width,
            maxHeight,
            note: "블록 경계에서만 분할했습니다. 표·문장은 자르지 않았습니다.",
            pages: manifest,
            createdAt,
          },
          null,
          2,
        ),
      );
      buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      filename = `${baseName}_split.zip`;
      break;
    }
    case "html_zip": {
      const zip = new JSZip();
      const imageFolder = zip.folder("images");
      const relativeSources = new Map<string, string>();
      for (const [photoId, photo] of photoBuffers) {
        const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
        const name = `photo-${photoId}.${ext}`;
        imageFolder?.file(name, photo.buffer);
        relativeSources.set(photoId, `images/${name}`);
      }
      const html = renderDetailPageHtml({
        productTitle: bundle.project.title,
        template,
        channel,
        blocks: bundle.blocks,
        photos: bundle.photos,
        facts: bundle.facts,
        brandKit: bundle.brandKit,
        imageSrc: (photoId) => relativeSources.get(photoId) ?? null,
        watermark,
      });
      zip.file("index.html", html);
      zip.file(
        "README.txt",
        [
          `${bundle.project.title} 상세페이지 (누구나 상세 페이지)`,
          "",
          "index.html 파일을 열면 인터넷 연결 없이 볼 수 있습니다.",
          `출력 시점 상태: ${project.status === "approved" ? "승인" : "초안"}`,
          `채널: ${channel.name} / 폭 ${channel.width}px`,
          `생성: ${new Date(createdAt).toLocaleString("ko-KR")}`,
        ].join("\n"),
      );
      buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      filename = `${baseName}_html.zip`;
      break;
    }
    case "project_json": {
      const json = {
        product: "누구나 상세 페이지",
        exportedAt: createdAt,
        project: bundle.project,
        facts: bundle.facts,
        blocks: bundle.blocks,
        photos: bundle.photos.map((photo) => ({
          id: photo.id,
          originalName: photo.originalName,
          role: photo.role,
          width: photo.width,
          height: photo.height,
          mime: photo.mime,
        })),
        template: bundle.template,
        channel: bundle.channel,
      };
      buffer = Buffer.from(JSON.stringify(json, null, 2), "utf8");
      filename = `${baseName}_project.json`;
      kind = "project_json";
      break;
    }
    default:
      throw badRequest("지원하지 않는 출력 형식입니다.");
  }

  const outputId = randomUUID();
  const key = storageKeys.output(project.id, outputId, filename);
  await storage.put(key, buffer);

  const record: OutputRecord = {
    id: outputId,
    projectId: project.id,
    kind,
    filename,
    path: key,
    bytes: buffer.byteLength,
    projectVersion: version,
    templateVersion: template.version,
    channelPresetId: channel.id,
    channelVersion: channel.version,
    snapshot: snapshotOf(bundle),
    createdAt,
  };
  repos.outputs.insert(record);

  if (sale && project.status === "approved") {
    repos.projects.update(project.id, { status: "downloaded", downloadedAt: createdAt });
  }

  void extra;
  return record;
}

function assertPhotosPresent(bundle: ProjectBundle): void {
  const photoIds = new Set(bundle.photos.map((photo) => photo.id));
  const missing: string[] = [];
  for (const block of bundle.blocks) {
    if (!block.visible) continue;
    if (block.type === "hero" && block.data.imagePhotoId && !photoIds.has(block.data.imagePhotoId)) {
      missing.push("대표 이미지");
    }
    if (block.type === "gallery") {
      for (const item of block.data.items) {
        if (item.photoId && !photoIds.has(item.photoId)) missing.push("사진·확대 컷");
      }
    }
  }
  if (missing.length > 0) {
    throw unprocessable(`사진 누락: ${[...new Set(missing)].join(", ")} 블록이 없는 사진을 가리킵니다.`);
  }
}

async function loadPhotoBuffers(
  storage: FileStorage,
  photos: Photo[],
): Promise<Map<string, { buffer: Buffer; mime: string }>> {
  const out = new Map<string, { buffer: Buffer; mime: string }>();
  for (const photo of photos) {
    const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
    const key = storageKeys.original(photo.projectId, photo.id, ext);
    if (!storage.exists(key)) continue;
    const buffer = await storage.get(key);
    out.set(photo.id, { buffer, mime: MIME_BY_EXT[ext] ?? "image/jpeg" });
  }
  return out;
}

export function buildBaseName(bundle: ProjectBundle, channelId: string, versionLabel: string): string {
  const sku =
    bundle.facts.find((fact) => fact.kind === "sku" && fact.status === "approved")?.value ??
    bundle.facts.find((fact) => fact.kind === "sku")?.value ??
    "SKU미확인";
  const safeSku = sku
    .replace(/[^0-9A-Za-z가-힣_-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 40);
  return `${safeSku}_ko_${channelId}_${versionLabel}`;
}

export function filenameFor(baseName: string, sequence: number, ext: string): string {
  return `${baseName}_${String(sequence).padStart(2, "0")}.${ext}`;
}

async function toJpeg(png: Buffer, quality: number): Promise<Buffer> {
  return sharp(png).flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true }).toBuffer();
}

async function renderStitched(html: string, width: number, heights: BlockHeight[]): Promise<Buffer> {
  const chunks = chunkForStitch(heights, 6000);
  if (chunks.length <= 1) return renderFullPagePng(html, width);

  const parts: Buffer[] = [];
  for (const chunk of chunks) {
    const chunkHtml = renderSubsetHtml(html, chunk.map((item) => item.blockId));
    parts.push(await renderFullPagePng(chunkHtml, width));
  }

  const metas = await Promise.all(parts.map((part) => sharp(part).metadata()));
  const totalHeight = metas.reduce((sum, meta) => sum + (meta.height ?? 0), 0);
  let top = 0;
  const composites = parts.map((part, index) => {
    const item = { input: part, top, left: 0 };
    top += metas[index].height ?? 0;
    return item;
  });
  return sharp({
    create: { width, height: totalHeight, channels: 3, background: "#ffffff" },
  })
    .composite(composites)
    .png()
    .toBuffer();
}

/** 전체 HTML 에서 특정 블록만 남긴다 (화면 밖 블록 제거). */
function renderSubsetHtml(html: string, blockIds: string[]): string {
  let output = html;
  const matched = html.match(/data-block-id="([^"]+)"/g) ?? [];
  for (const token of matched) {
    const id = token.split('"')[1];
    if (blockIds.includes(id)) continue;
    const pattern = new RegExp(`<section[^>]*data-block-id="${id}"[\\s\\S]*?</section>`, "g");
    output = output.replace(pattern, "");
  }
  return output;
}

async function assertWithinSize(buffer: Buffer, maxBytes: number, filename: string): Promise<void> {
  if (buffer.byteLength <= maxBytes) return;
  throw unprocessable(
    `${filename} 파일이 ${(buffer.byteLength / 1024 / 1024).toFixed(1)}MB 로 채널 최대 용량(${(maxBytes / 1024 / 1024).toFixed(0)}MB)을 넘습니다. 사진 수나 품질을 줄여 주세요.`,
    "file_too_large",
  );
}

export function outputDownloadName(output: OutputRecord): string {
  return escapeHtml(output.filename);
}
