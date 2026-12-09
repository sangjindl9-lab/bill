import type { PaletteOverride } from "@/lib/domain/types";

export interface ThumbnailInput {
  imageSrc: string;
  productTitle: string;
  badge: string;
  headline: string;
  palette: PaletteOverride | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 판매처 대표 썸네일(1000×1000) HTML.
 * 사진을 꽉 채우고 아래에 그라데이션·카피를 얹는다. 글자는 Chromium 이 렌더링하므로 한글이 깨지지 않는다.
 */
export function renderThumbnailHtml(input: ThumbnailInput): string {
  const primary = input.palette?.primary ?? "#0f172a";
  const accent = input.palette?.accent ?? "#2563eb";
  const badge = input.badge.trim();
  const headline = input.headline.trim();

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1000px; height: 1000px; overflow: hidden; }
  body { font-family: 'Noto Sans KR', 'Noto Sans CJK KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; background: #ffffff; }
  .thumb { position: relative; width: 1000px; height: 1000px; overflow: hidden; background: ${primary}; }
  .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0) 38%, rgba(0,0,0,0.55) 100%); }
  .badge { position: absolute; top: 56px; left: 56px; display: inline-block; padding: 14px 28px; border-radius: 999px; background: ${accent}; color: #ffffff; font-size: 30px; font-weight: 800; letter-spacing: 0.08em; box-shadow: 0 8px 24px rgba(0,0,0,0.18); }
  .copy { position: absolute; left: 56px; right: 56px; bottom: 64px; color: #ffffff; }
  .copy h1 { margin: 0; font-size: 74px; line-height: 1.16; letter-spacing: -0.03em; font-weight: 900; text-shadow: 0 4px 28px rgba(0,0,0,0.35); word-break: keep-all; }
  .copy p { margin: 20px 0 0; font-size: 30px; font-weight: 600; color: rgba(255,255,255,0.92); text-shadow: 0 2px 16px rgba(0,0,0,0.3); }
</style>
</head>
<body>
<div class="thumb">
  <img src="${escapeHtml(input.imageSrc)}" alt="${escapeHtml(input.productTitle)}" />
  <div class="shade"></div>
  ${badge ? `<div class="badge">${escapeHtml(badge)}</div>` : ""}
  <div class="copy">
    <h1>${escapeHtml(headline || input.productTitle)}</h1>
    ${headline && input.productTitle !== headline ? `<p>${escapeHtml(input.productTitle)}</p>` : ""}
  </div>
</div>
</body>
</html>`;
}
