import type { Template } from "@/lib/domain/templates";
import {
  BLOCK_LABEL,
  PHOTO_ROLE_LABEL,
  type AnyBlock,
  type BrandKit,
  type ChannelLike,
  type Fact,
  type Photo,
} from "@/lib/domain/types";

export interface RenderInput {
  productTitle: string;
  template: Template;
  channel: ChannelLike;
  blocks: AnyBlock[];
  photos: Photo[];
  facts: Fact[];
  brandKit: BrandKit | null;
  /** 사진 ID → 이미지 src (미리보기 URL 또는 data URI) */
  imageSrc: (photoId: string) => string | null;
  watermark: boolean;
  /** 이 블록들만 렌더링 (페이지 분할용) */
  onlyBlockIds?: string[];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function color(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : fallback;
}

export function renderDetailPageHtml(input: RenderInput): string {
  const { template, channel } = input;
  const visibleBlocks = input.blocks
    .filter((block) => block.visible)
    .filter((block) => !input.onlyBlockIds || input.onlyBlockIds.includes(block.id));

  const title = `${input.productTitle} 상세페이지 | 누구나 상세 페이지`;

  const css = `
    @page { margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #e9e9e9; }
    body { font-family: ${template.fontFamily}; color: ${template.palette.text}; -webkit-font-smoothing: antialiased; }
    .ndp-page { width: ${channel.width}px; margin: 0 auto; background: #ffffff; }
    .ndp-block { padding: 48px 40px; position: relative; }
    .ndp-block h2 { margin: 0 0 20px; font-size: 30px; line-height: 1.35; letter-spacing: -0.02em; }
    .ndp-block p { margin: 0; font-size: 19px; line-height: 1.65; white-space: pre-line; word-break: keep-all; }
    .ndp-hero { padding: 0; }
    .ndp-hero-text { padding: 40px 40px 28px; }
    .ndp-hero h1 { margin: 0 0 10px; font-size: 40px; line-height: 1.3; letter-spacing: -0.02em; word-break: keep-all; }
    .ndp-hero .sub { font-size: 20px; opacity: 0.8; margin: 0; }
    .ndp-hero img { display: block; width: 100%; height: auto; }
    .ndp-badge { display: inline-block; margin-bottom: 12px; padding: 6px 12px; border-radius: 999px; font-size: 15px; background: ${template.palette.accent}; color: #fff; }
    .ndp-points { display: grid; gap: 14px; }
    .ndp-point { display: flex; gap: 14px; padding: 18px; border-radius: 14px; background: rgba(0,0,0,0.035); page-break-inside: avoid; break-inside: avoid; }
    .ndp-point .num { flex: 0 0 auto; width: 30px; height: 30px; border-radius: 50%; background: ${template.palette.primary}; color: #fff; text-align: center; line-height: 30px; font-size: 15px; font-weight: 700; }
    .ndp-point h3 { margin: 0 0 6px; font-size: 20px; }
    .ndp-point p { font-size: 17px; opacity: 0.85; }
    .ndp-gallery figure { margin: 0 0 26px; page-break-inside: avoid; break-inside: avoid; }
    .ndp-gallery img { display: block; width: 100%; height: auto; border-radius: 12px; }
    .ndp-gallery figcaption { margin-top: 10px; font-size: 15px; opacity: 0.65; text-align: center; }
    .ndp-usage ol { margin: 0; padding-left: 22px; }
    .ndp-usage li { font-size: 18px; line-height: 1.7; margin-bottom: 10px; word-break: keep-all; }
    .ndp-spec table { width: 100%; border-collapse: collapse; table-layout: fixed; page-break-inside: avoid; break-inside: avoid; }
    .ndp-spec th, .ndp-spec td { border-bottom: 1px solid #e2ded6; padding: 14px 12px; font-size: 17px; line-height: 1.55; text-align: left; vertical-align: top; word-break: keep-all; overflow-wrap: anywhere; }
    .ndp-spec th { width: 34%; background: rgba(0,0,0,0.03); font-weight: 600; }
    .ndp-components ul { margin: 0 0 18px; padding-left: 20px; }
    .ndp-components li { font-size: 18px; line-height: 1.7; margin-bottom: 8px; word-break: keep-all; }
    .ndp-caution { padding: 18px; border-radius: 12px; background: #fff6e8; border: 1px solid #f0d8b0; }
    .ndp-caution h3 { margin: 0 0 10px; font-size: 17px; }
    .ndp-faq .qa { margin-bottom: 18px; page-break-inside: avoid; break-inside: avoid; }
    .ndp-faq .q { font-weight: 700; font-size: 18px; margin-bottom: 6px; }
    .ndp-faq .a { font-size: 17px; opacity: 0.88; }
    .ndp-faq .notice { margin-top: 18px; padding: 16px; border-radius: 12px; background: rgba(0,0,0,0.04); font-size: 16px; line-height: 1.6; }
    .ndp-empty { font-size: 16px; opacity: 0.55; }
    .ndp-mark { position: absolute; top: 12px; right: 16px; font-size: 12px; letter-spacing: 0.14em; color: rgba(0,0,0,0.35); border: 1px solid rgba(0,0,0,0.18); padding: 3px 8px; border-radius: 4px; background: rgba(255,255,255,0.7); }
    .ndp-footer { padding: 28px 40px 44px; font-size: 14px; color: rgba(0,0,0,0.45); text-align: center; border-top: 1px solid #eee; }
  `;

  const body = visibleBlocks
    .map((block) => renderBlock(block, input))
    .join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${css}</style>
</head>
<body>
<div class="ndp-page" id="ndp-page">
${body}
<div class="ndp-footer">${escapeHtml(input.productTitle)} · 누구나 상세 페이지로 만든 상세페이지</div>
</div>
</body>
</html>`;
}

function imageTag(src: string | null, alt: string): string {
  if (!src) return `<div class="ndp-empty">사진 없음</div>`;
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />`;
}

function blockShell(block: AnyBlock, inner: string, extraClass = "", watermark = false): string {
  const style = block.style;
  const background = color(style.backgroundColor, "#ffffff");
  const textColor = color(style.textColor, "#222222");
  const accent = color(style.accentColor, "#1f4d3f");
  const padding = Math.max(0, Math.min(160, style.paddingY));
  const align = style.align === "center" ? "center" : "left";
  return `<section class="ndp-block ${extraClass}" data-block-id="${escapeHtml(block.id)}" data-block-type="${block.type}" style="background:${background};color:${textColor};padding-top:${padding}px;padding-bottom:${padding}px;--ndp-accent:${accent};text-align:${align}">
  ${watermark ? `<span class="ndp-mark">초안</span>` : ""}
  ${inner}
</section>`;
}

function photoSrc(input: RenderInput, photoId: string | null): string | null {
  if (!photoId) return null;
  return input.imageSrc(photoId);
}

function renderBlock(block: AnyBlock, input: RenderInput): string {
  const wm = input.watermark;
  switch (block.type) {
    case "hero": {
      const image = photoSrc(input, block.data.imagePhotoId);
      const inner = `<div class="ndp-hero-text">
        ${block.data.badge ? `<span class="ndp-badge">${escapeHtml(block.data.badge)}</span>` : ""}
        <h1>${escapeHtml(block.data.heading)}</h1>
        ${block.data.subheading ? `<p class="sub">${escapeHtml(block.data.subheading)}</p>` : ""}
      </div>
      ${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(block.data.heading)}" />` : `<div class="ndp-hero-text ndp-empty">대표 사진이 지정되지 않았습니다.</div>`}`;
      return blockShell(block, inner, "ndp-hero", wm);
    }
    case "points": {
      const items = block.data.items.length
        ? `<div class="ndp-points">${block.data.items
            .map(
              (item, index) =>
                `<div class="ndp-point"><span class="num">${index + 1}</span><div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.body)}</p></div></div>`,
            )
            .join("")}</div>`
        : `<p class="ndp-empty">구매 포인트가 아직 없습니다.</p>`;
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${items}`, "", wm);
    }
    case "gallery": {
      const figures = block.data.items.length
        ? block.data.items
            .map(
              (item) =>
                `<figure>${imageTag(photoSrc(input, item.photoId), item.caption || "상품 사진")}${
                  item.caption ? `<figcaption>${escapeHtml(item.caption)}</figcaption>` : ""
                }</figure>`,
            )
            .join("")
        : `<p class="ndp-empty">사진이 아직 없습니다.</p>`;
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${figures}`, "ndp-gallery", wm);
    }
    case "usage": {
      const steps = block.data.steps.length
        ? `<ol>${block.data.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`
        : `<p class="ndp-empty">사용법이 아직 없습니다.</p>`;
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${steps}`, "ndp-usage", wm);
    }
    case "spec": {
      const rows = block.data.rows.length
        ? `<table><tbody>${block.data.rows
            .map(
              (row) =>
                `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`,
            )
            .join("")}</tbody></table>`
        : `<p class="ndp-empty">확인된 스펙이 아직 없습니다.</p>`;
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${rows}`, "ndp-spec", wm);
    }
    case "components": {
      const items = block.data.items.length
        ? `<ul>${block.data.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      const cautions = block.data.cautions.length
        ? `<div class="ndp-caution"><h3>주의사항</h3>${block.data.cautions
            .map((caution) => `<p>${escapeHtml(caution)}</p>`)
            .join("")}</div>`
        : "";
      const empty = !items && !cautions ? `<p class="ndp-empty">구성품·주의사항이 아직 없습니다.</p>` : "";
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${items}${cautions}${empty}`, "ndp-components", wm);
    }
    case "faq": {
      const qa = block.data.items
        .map(
          (item) =>
            `<div class="qa"><div class="q">Q. ${escapeHtml(item.q)}</div><div class="a">${escapeHtml(item.a)}</div></div>`,
        )
        .join("");
      const shipping = block.data.shipping
        ? `<div class="notice"><strong>배송 안내</strong><br />${escapeHtml(block.data.shipping)}</div>`
        : "";
      const exchange = block.data.exchange
        ? `<div class="notice"><strong>교환·반품 안내</strong><br />${escapeHtml(block.data.exchange)}</div>`
        : "";
      return blockShell(block, `<h2>${escapeHtml(block.data.title)}</h2>${qa}${shipping}${exchange}`, "ndp-faq", wm);
    }
    default:
      return "";
  }
}

/** 검수·편집 화면에서 블록 이름을 보여줄 때 쓴다. */
export function blockLabel(block: AnyBlock): string {
  return BLOCK_LABEL[block.type] ?? block.type;
}

export function photoRoleLabel(photo: Photo): string {
  return PHOTO_ROLE_LABEL[photo.role];
}
