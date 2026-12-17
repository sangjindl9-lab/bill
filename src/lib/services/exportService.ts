import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import sharp from "sharp";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import { getTemplate } from "@/lib/domain/templates";
import { BLOCK_LABEL, type AnyBlock, type OutputRecord, type Photo, type Project, type ProjectBundle } from "@/lib/domain/types";
import { measureBlocks, renderBlocksPng, renderFullPagePng } from "@/lib/render/browser";
import { escapeHtml, renderDetailPageHtml } from "@/lib/render/html";
import { chunkForStitch, planPages, type BlockHeight } from "@/lib/render/paginate";
import type { Repositories } from "@/lib/repositories";
import { badRequest, conflict, unprocessable } from "@/lib/security/errors";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { applyApprovedConversions, applyApprovedConversionsToFacts, assertLocalizationReady } from "@/lib/i18n/service";
import { buildContentBundle } from "@/lib/export/bundle";
import { loadBundle, snapshotOf } from "./projectService";

export interface ExportOptions {
  kind: OutputRecord["kind"];
  /** true 면 초안(워터마크) 출력. 판매용 출력은 승인 상태에서만 가능하다. */
  draft?: boolean;
  sectionBlockIds?: string[];
  maxHeight?: number | null;
  partialBlockIds?: string[];
  /** ko(기본) | en | ja — en/ja 는 번역본의 블록·사실을 쓴다. */
  locale?: "ko" | "en" | "ja";
  /** 판매처별 규격(네이버 848/860, 쿠팡 780, 토스 1080, 자사몰 1000). 없으면 프로젝트 설정값. */
  channelPresetId?: string;
}

const COMBINED_WIDTH = 1080;
/** 합본은 판매처 상한이 없는 마스터 파일이다. 실수로 거대한 파일이 나오지 않도록만 막는다. */
const COMBINED_MAX_BYTES = 40 * 1024 * 1024;

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

export async function exportProject(
  repos: Repositories,
  project: Project,
  options: ExportOptions,
  storage: FileStorage = getStorage(),
): Promise<OutputRecord> {
  const bundle = loadBundle(repos, project);
  const sale = !options.draft;
  const channel = getChannelPreset(options.channelPresetId ?? project.channelPresetId);
  const template = getTemplate(project.templateId);
  const locale = options.locale ?? "ko";

  let renderBlocks = bundle.blocks;
  let renderFacts = bundle.facts;
  let renderTitle = project.title;
  if (locale !== "ko") {
    const localization = repos.localizations.get(project.id, locale);
    if (!localization) {
      throw unprocessable(`${locale.toUpperCase()} 번역본이 없습니다. 다국어 버전을 먼저 만들어 주세요.`, "localization_missing");
    }
    assertLocalizationReady(localization, sale);
    renderBlocks = applyApprovedConversions(localization.blocks, localization.conversions);
    renderFacts = applyApprovedConversionsToFacts(localization.facts, localization.conversions);
    renderTitle = localization.title;
  }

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

  const visibleBlocks = renderBlocks.filter((block) => block.visible);
  if (visibleBlocks.length === 0) throw unprocessable("출력할 블록이 없습니다.");

  assertPhotosPresent(renderBlocks, bundle.photos);

  const photoBuffers = await loadPhotoBuffers(storage, bundle.photos);
  const dataUris = new Map<string, string>();
  for (const [photoId, photo] of photoBuffers) {
    dataUris.set(photoId, `data:${photo.mime};base64,${photo.buffer.toString("base64")}`);
  }

  const watermark = sale ? false : true;
  const fullHtml = renderDetailPageHtml({
    productTitle: renderTitle,
    template,
    channel,
    blocks: renderBlocks,
    photos: bundle.photos,
    facts: renderFacts,
    brandKit: bundle.brandKit,
    imageSrc: (photoId) => dataUris.get(photoId) ?? null,
    watermark,
    palette: project.palette ?? null,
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
  const baseName = buildBaseName(bundle, channel.id, versionLabel, locale);
  const createdAt = new Date().toISOString();
  const maxHeight = options.maxHeight ?? channel.maxHeight;

  let buffer: Buffer;
  let filename: string;
  let kind = options.kind;
  let extra: Record<string, unknown> = {};
  let channelIdForRecord = channel.id;
  let channelVersionForRecord = channel.version;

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
    case "combined":
    case "combined_png": {
      // 고해상도 세로 합본 1장 — 판매처 규격과 무관하게 1080px 풀블리드로 그린다.
      // (참고 오픈소스 codex-sangpye 의 1080×세로 합본과 같은 형식)
      const combinedChannel = { width: COMBINED_WIDTH, maxHeight: null };
      const combinedHtml = renderDetailPageHtml({
        productTitle: renderTitle,
        template,
        channel: combinedChannel,
        blocks: renderBlocks,
        photos: bundle.photos,
        facts: renderFacts,
        brandKit: bundle.brandKit,
        imageSrc: (photoId) => dataUris.get(photoId) ?? null,
        watermark,
        palette: project.palette ?? null,
      });
      const combinedHeights = await measureBlocks(combinedHtml, COMBINED_WIDTH);
      const wideOverflow = combinedHeights.filter((item) => item.overflow);
      if (wideOverflow.length > 0) {
        const labels = wideOverflow
          .map((item) => BLOCK_LABEL[item.type as keyof typeof BLOCK_LABEL] ?? item.type)
          .join(", ");
        throw unprocessable(`글자 넘침이 감지된 블록이 있습니다: ${labels}. 블록 내용을 줄여 주세요.`, "text_overflow");
      }
      const combinedPng = await renderStitched(combinedHtml, COMBINED_WIDTH, combinedHeights);
      const ext = options.kind === "combined_png" ? "png" : "jpg";
      buffer = ext === "png" ? combinedPng : await toJpeg(combinedPng, 92);
      filename = `${buildBaseName(bundle, "combined1080", versionLabel, locale)}.${ext}`;
      channelIdForRecord = "combined1080";
      channelVersionForRecord = COMBINED_WIDTH.toString();
      if (buffer.byteLength > COMBINED_MAX_BYTES) {
        throw unprocessable(
          `합본 파일이 ${(buffer.byteLength / 1024 / 1024).toFixed(1)}MB 입니다. 섹션을 줄이거나 사진 수를 줄여 주세요.`,
          "file_too_large",
        );
      }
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
          productTitle: renderTitle,
          template,
          channel,
          blocks: renderBlocks,
          photos: bundle.photos,
          facts: renderFacts,
          brandKit: bundle.brandKit,
          imageSrc: (photoId) => dataUris.get(photoId) ?? null,
          watermark,
          palette: project.palette ?? null,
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
            const block = renderBlocks.find((item) => item.id === blockId);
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
        const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : photo.mime === "image/gif" ? "gif" : "jpg";
        const name = `photo-${photoId}.${ext}`;
        imageFolder?.file(name, photo.buffer);
        relativeSources.set(photoId, `images/${name}`);
      }
      const html = renderDetailPageHtml({
        productTitle: renderTitle,
        template,
        channel,
        blocks: renderBlocks,
        photos: bundle.photos,
        facts: renderFacts,
        brandKit: bundle.brandKit,
        imageSrc: (photoId) => relativeSources.get(photoId) ?? null,
        watermark,
        palette: project.palette ?? null,
      });
      zip.file("index.html", html);
      zip.file(
        "README.txt",
        [
          `${renderTitle} 상세페이지 (누구나 상세 페이지)`,
          "",
          "index.html 파일을 열면 인터넷 연결 없이 볼 수 있습니다.",
          `언어: ${locale}`,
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
        locale,
        project: bundle.project,
        facts: renderFacts,
        blocks: renderBlocks,
        localizations: repos.localizations.list(project.id).map((item) => ({
          locale: item.locale,
          status: item.status,
          title: item.title,
        })),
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
    case "bundle_zip": {
      const png = await renderStitched(fullHtml, width, heights);
      const detailJpeg = await toJpeg(png, 92);
      const bundleResult = await buildContentBundle({
        bundle,
        blocks: renderBlocks,
        facts: renderFacts,
        title: renderTitle,
        photos: bundle.photos,
        photoBuffers,
        detailJpeg,
        locale,
        versionLabel,
      });
      buffer = bundleResult.buffer;
      const sku = baseName.split("_ko_")[0].split("_en_")[0].split("_ja_")[0];
      filename = `${sku}_bundle_${locale}_${versionLabel}.zip`;
      kind = "bundle_zip";
      extra = { manifest: bundleResult.manifest };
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
    channelPresetId: channelIdForRecord,
    channelVersion: channelVersionForRecord,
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

function assertPhotosPresent(blocks: AnyBlock[], photos: Photo[]): void {
  const photoIds = new Set(photos.map((photo) => photo.id));
  const missing: string[] = [];
  for (const block of blocks) {
    if (!block.visible) continue;
    if (block.type === "hero" && block.data.imagePhotoId && !photoIds.has(block.data.imagePhotoId)) {
      missing.push("대표 이미지");
    }
    if (block.type === "story" && block.data.photoId && !photoIds.has(block.data.photoId)) {
      missing.push("전후 이야기");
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
    const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : photo.mime === "image/gif" ? "gif" : "jpg";
    const key = storageKeys.original(photo.projectId, photo.id, ext);
    if (!storage.exists(key)) continue;
    const buffer = await storage.get(key);
    out.set(photo.id, { buffer, mime: MIME_BY_EXT[ext] ?? "image/jpeg" });
  }
  return out;
}

export function buildBaseName(
  bundle: ProjectBundle,
  channelId: string,
  versionLabel: string,
  locale = "ko",
): string {
  const sku =
    bundle.facts.find((fact) => fact.kind === "sku" && fact.status === "approved")?.value ??
    bundle.facts.find((fact) => fact.kind === "sku")?.value ??
    "SKU미확인";
  const safeSku = sku
    .replace(/[^0-9A-Za-z가-힣_-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 40);
  return `${safeSku}_${locale}_${channelId}_${versionLabel}`;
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
