import type { Template } from "@/lib/domain/templates";
import {
  BLOCK_LABEL,
  PHOTO_ROLE_LABEL,
  type AnyBlock,
  type BrandKit,
  type ChannelLike,
  type Fact,
  type PaletteOverride,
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
  /** 편집 화면 미리보기용. 블록·문구를 클릭하면 편집 패널로 연결하는 스크립트를 넣는다. 내보내기에는 쓰지 않는다. */
  editorMode?: boolean;
  /** 레퍼런스에서 추출한 색감. 없으면 템플릿 색을 쓴다. */
  palette?: PaletteOverride | null;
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

function hexTriplet(value: string): string {
  const hex = value.replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((char) => char + char).join("") : hex.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "0,0,0";
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16)).join(",");
}

/** 어두운 팔레트인지 — 글자·구분선 색을 밝게 뒤집는 데 쓴다. */
function darkPalette(hex: string): boolean {
  const [r, g, b] = hexTriplet(hex).split(",").map(Number);
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) < 0.45;
}

/** 상세페이지는 채널 폭에 맞춰 그대로 그린다. 848px 기준으로 만든 값을 비율로 맞춘다. */
function scaler(width: number) {
  const factor = width / 848;
  return (value: number) => Math.round(value * factor);
}

export function renderDetailPageHtml(input: RenderInput): string {
  const { template, channel } = input;
  const px = scaler(channel.width);
  const visibleBlocks = input.blocks
    .filter((block) => block.visible)
    .filter((block) => !input.onlyBlockIds || input.onlyBlockIds.includes(block.id));

  const title = `${input.productTitle} 상세페이지 | 누구나 상세 페이지`;
  const palette = input.palette ?? template.palette;
  const primary = palette.primary;
  const accent = palette.accent;
  const ink = palette.text;
  const inkRgb = hexTriplet(ink);
  const accentRgb = hexTriplet(accent);
  /** 본문 보조 글자·구분선 — 팔레트 글자색을 투명도만 바꿔 쓴다(다크 테마에서도 읽힌다). */
  const soft = (alpha: number) => `rgba(${inkRgb}, ${alpha})`;
  const dark = darkPalette(palette.background);

  const css = `
    @page { margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #efedea; }
    body {
      font-family: 'Noto Sans KR', 'Noto Sans CJK KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
      color: ${ink};
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      word-break: keep-all;
    }
    img { max-width: 100%; }
    .ndp-page { width: ${channel.width}px; margin: 0 auto; background: #ffffff; position: relative; overflow: hidden; }
    .ndp-block { position: relative; overflow: hidden; }
    .ndp-block h1, .ndp-block h2, .ndp-block h3, .ndp-block p { margin: 0; }

    /* 공통 타이포 */
    .kicker { display: block; font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.28em; font-weight: 700; color: ${accent}; text-transform: uppercase; }
    .section-head { padding: 0 ${px(56)}px; margin-bottom: ${px(34)}px; }
    .section-head h2 { margin-top: ${px(12)}px; font-size: calc(${px(34)}px * var(--fs, 1)); line-height: 1.32; letter-spacing: -0.03em; font-weight: 800; }
    .section-head p { margin-top: ${px(12)}px; font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.7; color: ${soft(0.62)}; }

    /* 1. 표지 */
    .ndp-hero { padding: 0; }
    .hero-media { position: relative; width: 100%; background: ${primary}; }
    .hero-media img { display: block; width: 100%; height: auto; }
    .hero-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0.08) 55%, rgba(0,0,0,0.72) 100%); }
    .hero-copy { position: absolute; left: 0; right: 0; bottom: 0; padding: ${px(56)}px ${px(52)}px ${px(52)}px; color: #fff; }
    .hero-copy .badge { display: inline-block; margin-bottom: ${px(18)}px; padding: ${px(8)}px ${px(16)}px; border: 1px solid rgba(255,255,255,0.7); border-radius: ${px(999)}px; font-size: calc(${px(13)}px * var(--fs, 1)); letter-spacing: 0.12em; font-weight: 600; }
    .hero-copy h1 { font-size: calc(${px(46)}px * var(--fs, 1)); line-height: 1.24; letter-spacing: -0.035em; font-weight: 800; text-shadow: 0 2px 24px rgba(0,0,0,0.25); }
    .hero-copy p { margin-top: ${px(16)}px; font-size: calc(${px(19)}px * var(--fs, 1)); line-height: 1.62; color: rgba(255,255,255,0.9); }
    .hero-plain { padding: ${px(92)}px ${px(52)}px ${px(72)}px; background: ${primary}; color: #fff; }
    .hero-plain h1 { font-size: calc(${px(42)}px * var(--fs, 1)); line-height: 1.28; letter-spacing: -0.03em; font-weight: 800; }
    .hero-plain p { margin-top: ${px(18)}px; font-size: calc(${px(19)}px * var(--fs, 1)); line-height: 1.65; color: rgba(255,255,255,0.85); }
    .hero-scroll { padding: ${px(22)}px 0; text-align: center; font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.3em; color: ${soft(0.38)}; background: #ffffff; }

    /* 2. 후킹·공감 */
    .ndp-hook { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; text-align: center; }
    .ndp-hook .eyebrow { font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.34em; font-weight: 700; color: ${accent}; }
    .ndp-hook h2 { margin: ${px(20)}px auto 0; max-width: ${px(640)}px; font-size: calc(${px(38)}px * var(--fs, 1)); line-height: 1.34; letter-spacing: -0.03em; font-weight: 800; }
    .ndp-hook .lead { margin: ${px(22)}px auto 0; max-width: ${px(620)}px; font-size: calc(${px(18)}px * var(--fs, 1)); line-height: 1.78; color: ${soft(0.66)}; white-space: pre-line; }
    .hook-list { list-style: none; margin: ${px(36)}px auto 0; padding: 0; max-width: ${px(600)}px; text-align: left; }
    .hook-list li { display: flex; gap: ${px(14)}px; align-items: flex-start; padding: ${px(16)}px 0; border-top: 1px solid ${soft(0.09)}; font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.6; font-weight: 500; }
    .hook-list li:last-child { border-bottom: 1px solid ${soft(0.09)}; }
    .hook-list .dot { flex: 0 0 auto; width: ${px(7)}px; height: ${px(7)}px; margin-top: ${px(9)}px; border-radius: 50%; background: ${accent}; }
    .hook-detail { margin: ${px(44)}px auto 0; padding-top: ${px(34)}px; max-width: ${px(620)}px; border-top: 1px solid ${soft(0.1)}; text-align: left; }
    .hook-detail h3 { font-size: calc(${px(15)}px * var(--fs, 1)); font-weight: 700; letter-spacing: 0.06em; color: ${primary}; margin-bottom: ${px(14)}px; }
    .hook-detail p { font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.85; color: ${soft(0.68)}; white-space: pre-line; }

    /* 3. 특장점 (사진 + 카피 교차) */
    .ndp-points { padding: ${px(84)}px 0 ${px(40)}px; background: #ffffff; }
    .point-row { display: flex; align-items: stretch; gap: 0; margin-bottom: ${px(56)}px; page-break-inside: avoid; break-inside: avoid; }
    .point-row.reverse { flex-direction: row-reverse; }
    .point-row figure { flex: 0 0 52%; margin: 0; min-width: 0; background: ${palette.background}; }
    .point-row figure img { display: block; width: 100%; height: 100%; object-fit: cover; aspect-ratio: 4 / 5; }
    .point-row .point-copy { flex: 1 1 48%; min-width: 0; padding: ${px(40)}px ${px(40)}px ${px(20)}px ${px(32)}px; display: flex; flex-direction: column; justify-content: center; }
    .point-row.reverse .point-copy { padding: ${px(40)}px ${px(32)}px ${px(20)}px ${px(40)}px; }
    .point-copy .tag { font-size: calc(${px(11)}px * var(--fs, 1)); letter-spacing: 0.26em; font-weight: 700; color: ${accent}; }
    .point-copy h3 { margin-top: ${px(14)}px; font-size: calc(${px(26)}px * var(--fs, 1)); line-height: 1.36; letter-spacing: -0.025em; font-weight: 800; }
    .point-copy p { margin-top: ${px(14)}px; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.76; color: ${soft(0.64)}; white-space: pre-line; }
    .point-text-only { padding: ${px(26)}px ${px(56)}px; border-top: 1px solid ${soft(0.08)}; }

    /* 4. 화보 (착용·연출 컷) */
    .ndp-gallery { padding: ${px(76)}px 0 ${px(60)}px; background: ${palette.background}; }
    .shot { margin: 0 0 ${px(18)}px; page-break-inside: avoid; break-inside: avoid; position: relative; }
    .shot img { display: block; width: 100%; height: auto; }
    .shot figcaption { position: absolute; left: ${px(22)}px; bottom: ${px(22)}px; padding: ${px(7)}px ${px(14)}px; background: rgba(255,255,255,0.92); border-radius: ${px(999)}px; font-size: calc(${px(12)}px * var(--fs, 1)); font-weight: 600; letter-spacing: 0.04em; color: rgba(0,0,0,0.7); }
    .shot-grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${px(6)}px; }
    .shot-grid .shot { margin: 0; }
    .shot-grid .shot img { aspect-ratio: 1 / 1; object-fit: cover; }
    .shot-grid .shot figcaption { left: ${px(12)}px; bottom: ${px(12)}px; font-size: calc(${px(11)}px * var(--fs, 1)); }

    /* 4-2. 고정 배너 (이벤트·공지·브랜드 이미지) — 페이지 폭에 꽉 차게 */
    .ndp-banner { padding: 0; background: #ffffff; }
    .ndp-banner figure { margin: 0; }
    .ndp-banner img { display: block; width: 100%; height: auto; }
    .ndp-banner a { display: block; }

    /* 5. 사용법 */
    .ndp-usage { padding: ${px(84)}px ${px(56)}px; background: #ffffff; }
    .step-list { list-style: none; margin: 0; padding: 0; }
    .step-list li { display: flex; gap: ${px(20)}px; padding: ${px(22)}px 0; border-top: 1px solid ${soft(0.09)}; }
    .step-list li:last-child { border-bottom: 1px solid ${soft(0.09)}; }
    .step-list .num { flex: 0 0 auto; font-size: calc(${px(22)}px * var(--fs, 1)); font-weight: 800; color: ${accent}; letter-spacing: -0.02em; width: ${px(34)}px; }
    .step-list .text { font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.72; color: ${soft(0.78)}; }
    .styling-quote { margin-top: ${px(34)}px; padding: ${px(26)}px ${px(28)}px; border-left: ${px(4)}px solid ${accent}; background: ${palette.background}; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.78; color: ${soft(0.7)}; }

    /* 6. 스펙 표 */
    .ndp-spec { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; }
    .spec-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .spec-table th, .spec-table td { padding: ${px(18)}px 0; border-bottom: 1px solid ${soft(0.1)}; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.6; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    .spec-table th { width: 34%; padding-right: ${px(16)}px; font-weight: 600; color: ${soft(0.52)}; }
    .spec-table td { color: ${soft(0.86)}; font-weight: 500; }

    /* 7. 구성품·주의 */
    .ndp-components { padding: ${px(84)}px ${px(56)}px; background: #ffffff; }
    .check-list { list-style: none; margin: 0 0 ${px(30)}px; padding: 0; }
    .check-list li { position: relative; padding: ${px(10)}px 0 ${px(10)}px ${px(30)}px; font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.65; }
    .check-list li::before { content: ""; position: absolute; left: 0; top: ${px(18)}px; width: ${px(11)}px; height: ${px(6)}px; border-left: ${px(2)}px solid ${primary}; border-bottom: ${px(2)}px solid ${primary}; transform: rotate(-45deg); }
    .caution-box { padding: ${px(24)}px ${px(26)}px; background: #fff8ec; border: 1px solid #f0ddbd; border-radius: ${px(6)}px; }
    .caution-box h3 { font-size: calc(${px(14)}px * var(--fs, 1)); letter-spacing: 0.14em; font-weight: 700; color: #9a6b22; margin-bottom: ${px(12)}px; }
    .caution-box p { font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.72; color: ${soft(0.68)}; }
    .caution-box p + p { margin-top: ${px(8)}px; }

    /* 8. FAQ */
    .ndp-faq { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; }
    .qa { padding: ${px(24)}px 0; border-top: 1px solid ${soft(0.1)}; page-break-inside: avoid; break-inside: avoid; }
    .qa:last-of-type { border-bottom: 1px solid ${soft(0.1)}; }
    .qa .q { display: flex; gap: ${px(12)}px; font-size: calc(${px(18)}px * var(--fs, 1)); font-weight: 700; line-height: 1.55; letter-spacing: -0.01em; }
    .qa .q .mark { color: ${accent}; font-weight: 800; }
    .qa .a { margin-top: ${px(10)}px; padding-left: ${px(30)}px; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.76; color: ${soft(0.66)}; white-space: pre-line; }
    .notice-grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${px(12)}px; margin-top: ${px(30)}px; }
    .notice-card { padding: ${px(22)}px; border-radius: ${px(6)}px; background: #ffffff; border: 1px solid ${soft(0.07)}; }
    .notice-card strong { display: block; font-size: calc(${px(13)}px * var(--fs, 1)); letter-spacing: 0.1em; color: ${primary}; margin-bottom: ${px(10)}px; }
    .notice-card p { font-size: calc(${px(14)}px * var(--fs, 1)); line-height: 1.68; color: ${soft(0.62)}; }

    /* ─────────────── 13섹션 설득 구조 — 카드·표·문장형 섹션 ─────────────── */
    .lead-copy { padding: 0 ${px(56)}px; font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.82; color: ${soft(0.66)}; white-space: pre-line; }

    /* 9. 문제 정의 — 원인 01/02/03 */
    .ndp-problem { padding: ${px(84)}px 0; background: #ffffff; }
    .cause-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(${px(200)}px, 1fr)); gap: ${px(12)}px; padding: 0 ${px(56)}px; margin-top: ${px(34)}px; }
    .cause-card { padding: ${px(24)}px ${px(22)}px ${px(26)}px; border-radius: ${px(12)}px; background: ${soft(0.045)}; border: 1px solid ${soft(0.08)}; }
    .cause-card .num { display: block; font-size: calc(${px(12)}px * var(--fs, 1)); font-weight: 800; letter-spacing: 0.2em; color: ${accent}; }
    .cause-card h3 { margin-top: ${px(12)}px; font-size: calc(${px(19)}px * var(--fs, 1)); line-height: 1.42; letter-spacing: -0.02em; font-weight: 700; }
    .cause-card p { margin-top: ${px(8)}px; font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.72; color: ${soft(0.62)}; white-space: pre-line; }

    /* 10. 전후 이야기 — BEFORE / AFTER */
    .ndp-story { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; }
    .story-split { display: grid; grid-template-columns: 1fr 1fr; gap: ${px(10)}px; margin-top: ${px(28)}px; }
    .story-panel { padding: ${px(26)}px ${px(22)}px ${px(28)}px; border-radius: ${px(12)}px; }
    .story-panel .label { display: block; font-size: calc(${px(11)}px * var(--fs, 1)); letter-spacing: 0.26em; font-weight: 800; }
    .story-panel p { margin-top: ${px(12)}px; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.76; white-space: pre-line; }
    .story-panel.before { background: ${soft(0.055)}; }
    .story-panel.before .label { color: ${soft(0.42)}; }
    .story-panel.before p { color: ${soft(0.6)}; }
    .story-panel.after { background: rgba(${accentRgb}, 0.1); box-shadow: inset 0 0 0 1px rgba(${accentRgb}, 0.22); }
    .story-panel.after .label { color: ${accent}; }
    .story-panel.after p { color: ${ink}; }
    .story-turn { margin-top: ${px(16)}px; padding: ${px(18)}px ${px(22)}px; border-left: ${px(4)}px solid ${accent}; background: ${soft(0.03)}; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.72; font-weight: 600; }
    .story-photo { margin-top: ${px(22)}px; }
    .story-photo img { display: block; width: 100%; height: auto; border-radius: ${px(10)}px; }

    /* 11. 확인 포인트 — 체크 카드 + (직접 넣은) 후기 */
    .ndp-proof { padding: ${px(84)}px 0; background: #ffffff; }
    .proof-grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${px(10)}px; padding: 0 ${px(56)}px; margin-top: ${px(30)}px; }
    .proof-card { display: flex; gap: ${px(12)}px; align-items: flex-start; padding: ${px(18)}px ${px(18)}px ${px(18)}px ${px(16)}px; border-radius: ${px(10)}px; border: 1px solid ${soft(0.1)}; }
    .proof-card .mark { flex: 0 0 auto; width: ${px(20)}px; height: ${px(20)}px; margin-top: ${px(1)}px; border-radius: 50%; background: rgba(${accentRgb}, 0.14); color: ${accent}; font-size: calc(${px(12)}px * var(--fs, 1)); font-weight: 800; line-height: ${px(20)}px; text-align: center; }
    .proof-card p { font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.68; font-weight: 500; }
    .quote-list { margin: ${px(26)}px ${px(56)}px 0; }
    .quote { padding: ${px(20)}px 0; border-top: 1px solid ${soft(0.1)}; }
    .quote p { font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.78; color: ${soft(0.78)}; }
    .quote .author { margin-top: ${px(10)}px; font-size: calc(${px(13)}px * var(--fs, 1)); letter-spacing: 0.04em; color: ${soft(0.45)}; }

    /* 12. 만든 사람의 기준 */
    .ndp-authority { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; }
    .authority-card { margin-top: ${px(26)}px; padding: ${px(28)}px ${px(26)}px ${px(26)}px; border-radius: ${px(12)}px; background: ${soft(0.04)}; border-left: ${px(4)}px solid ${accent}; }
    .authority-card .who { display: flex; gap: ${px(10)}px; align-items: baseline; justify-content: space-between; padding-bottom: ${px(14)}px; border-bottom: 1px solid ${soft(0.1)}; }
    .authority-card .who strong { font-size: calc(${px(16)}px * var(--fs, 1)); font-weight: 800; letter-spacing: -0.01em; }
    .authority-card .who span { font-size: calc(${px(13)}px * var(--fs, 1)); color: ${soft(0.5)}; }
    .authority-card .body { margin-top: ${px(14)}px; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.8; color: ${soft(0.7)}; white-space: pre-line; }
    .authority-points { list-style: none; margin: ${px(16)}px 0 0; padding: 0; }
    .authority-points li { position: relative; padding-left: ${px(18)}px; margin-top: ${px(10)}px; font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.7; color: ${soft(0.72)}; }
    .authority-points li::before { content: ""; position: absolute; left: 0; top: ${px(9)}px; width: ${px(6)}px; height: ${px(6)}px; border-radius: 50%; background: ${accent}; }

    /* 13. 구매 안심 — 배송·교환·문의 */
    .ndp-risk { padding: ${px(84)}px 0; background: #ffffff; }
    .risk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(${px(190)}px, 1fr)); gap: ${px(10)}px; padding: 0 ${px(56)}px; margin-top: ${px(28)}px; }
    .risk-card { padding: ${px(22)}px ${px(20)}px; border-radius: ${px(10)}px; border: 1px solid ${soft(0.1)}; background: ${soft(0.025)}; }
    .risk-card .shield { display: block; font-size: calc(${px(11)}px * var(--fs, 1)); letter-spacing: 0.18em; font-weight: 800; color: ${accent}; }
    .risk-card h3 { margin-top: ${px(10)}px; font-size: calc(${px(17)}px * var(--fs, 1)); font-weight: 700; line-height: 1.45; letter-spacing: -0.01em; }
    .risk-card p { margin-top: ${px(8)}px; font-size: calc(${px(14)}px * var(--fs, 1)); line-height: 1.68; color: ${soft(0.62)}; white-space: pre-line; }
    .risk-note { margin: ${px(20)}px ${px(56)}px 0; padding: ${px(16)}px ${px(18)}px; border-radius: ${px(8)}px; background: ${soft(0.04)}; font-size: calc(${px(14)}px * var(--fs, 1)); line-height: 1.7; color: ${soft(0.6)}; }

    /* 14. 비교표 */
    .ndp-compare { padding: ${px(84)}px ${px(56)}px; background: ${palette.background}; }
    .compare-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: ${px(26)}px; }
    .compare-table th { padding: ${px(12)}px ${px(10)}px; font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.06em; font-weight: 700; color: ${soft(0.5)}; text-align: left; border-bottom: 1px solid ${soft(0.16)}; }
    .compare-table th.after-col { color: ${accent}; }
    .compare-table td { padding: ${px(16)}px ${px(10)}px; border-bottom: 1px solid ${soft(0.08)}; font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.66; vertical-align: top; overflow-wrap: anywhere; }
    .compare-table td.point { font-weight: 700; letter-spacing: -0.01em; }
    .compare-table td.before { color: ${soft(0.48)}; }
    .compare-table td.after { color: ${accent}; font-weight: 600; }

    /* 15. 대상 필터 — 추천 / 천천히 */
    .ndp-filter { padding: ${px(84)}px ${px(56)}px; background: #ffffff; }
    .filter-grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${px(10)}px; margin-top: ${px(26)}px; }
    .filter-col { padding: ${px(22)}px ${px(20)}px ${px(24)}px; border-radius: ${px(12)}px; }
    .filter-col.yes { background: rgba(${accentRgb}, 0.09); }
    .filter-col.no { background: ${soft(0.045)}; }
    .filter-col h3 { font-size: calc(${px(15)}px * var(--fs, 1)); font-weight: 800; letter-spacing: -0.01em; }
    .filter-col.yes h3 { color: ${accent}; }
    .filter-col.no h3 { color: ${soft(0.62)}; }
    .filter-col ul { list-style: none; margin: ${px(14)}px 0 0; padding: 0; }
    .filter-col li { position: relative; padding-left: ${px(20)}px; margin-top: ${px(10)}px; font-size: calc(${px(15)}px * var(--fs, 1)); line-height: 1.66; }
    .filter-col.yes li::before { content: "✓"; position: absolute; left: 0; top: 0; color: ${accent}; font-weight: 800; }
    .filter-col.no li::before { content: "–"; position: absolute; left: 0; top: 0; color: ${soft(0.4)}; font-weight: 700; }
    .filter-col.no li { color: ${soft(0.62)}; }

    /* 16. 마지막 안내 (CTA) */
    .ndp-cta { background: ${primary}; }
    .cta-inner { padding: ${px(74)}px ${px(48)}px ${px(70)}px; background: ${primary}; text-align: center; color: #ffffff; }
    .cta-inner h2 { font-size: calc(${px(34)}px * var(--fs, 1)); line-height: 1.3; letter-spacing: -0.03em; font-weight: 800; }
    .cta-inner p { margin: ${px(16)}px auto 0; max-width: ${px(560)}px; font-size: calc(${px(17)}px * var(--fs, 1)); line-height: 1.78; color: rgba(255,255,255,0.84); white-space: pre-line; }
    .cta-button { display: inline-block; margin-top: ${px(28)}px; padding: ${px(16)}px ${px(40)}px; border-radius: ${px(999)}px; background: ${accent}; color: #ffffff; font-size: calc(${px(17)}px * var(--fs, 1)); font-weight: 800; letter-spacing: -0.01em; }
    .cta-note { margin-top: ${px(14)}px; font-size: calc(${px(13)}px * var(--fs, 1)); line-height: 1.6; color: rgba(255,255,255,0.6); }

    /* 편집 화면에서만 쓰는 클릭 안내 (내보내기 HTML 에는 들어가지 않는다) */
    .ndp-editor [data-block-id] { cursor: pointer; }
    .ndp-editor [data-ndp-field] { cursor: text; }
    .ndp-editor [data-block-id]:hover { outline: 2px dashed rgba(37, 99, 235, 0.45); outline-offset: -2px; }
    .ndp-editor [data-ndp-field]:hover { outline: 2px solid #2563eb; outline-offset: 2px; background: rgba(37, 99, 235, 0.08); }
    .ndp-editor .ndp-selected { outline: 3px solid #2563eb; outline-offset: -3px; }

    /* 대표 이미지 카드형 배치 (표지 스타일에서 고른다) */
    .hero-card-media { margin: 0 ${px(40)}px; overflow: hidden; background: ${soft(0.05)}; }
    .hero-card-media img { display: block; width: 100%; height: auto; }
    .hero-card-copy { padding: ${px(34)}px ${px(52)}px 0; }
    .hero-card-copy .badge { display: inline-block; margin-bottom: ${px(14)}px; padding: ${px(7)}px ${px(14)}px; border: 1px solid ${soft(0.3)}; border-radius: ${px(999)}px; font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.12em; font-weight: 600; color: ${accent}; }
    .hero-card-copy h1 { font-size: calc(${px(40)}px * var(--fs, 1)); line-height: 1.26; letter-spacing: -0.03em; font-weight: 800; }
    .hero-card-copy p { margin-top: ${px(14)}px; font-size: calc(${px(18)}px * var(--fs, 1)); line-height: 1.66; color: ${soft(0.7)}; }

    /* 어두운 팔레트 보정 — 흰 카드를 어두운 톤에 맞춘다 */
    .ndp-dark .hero-scroll { background: transparent; color: ${soft(0.4)}; }
    .ndp-dark .notice-card { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.14); }
    .ndp-dark .caution-box { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.18); }

    .ndp-empty { padding: ${px(40)}px; text-align: center; font-size: calc(${px(15)}px * var(--fs, 1)); color: ${soft(0.4)}; }
    .ndp-draft-flag { position: absolute; z-index: 5; top: ${px(16)}px; left: ${px(16)}px; padding: ${px(7)}px ${px(14)}px; background: rgba(20,20,20,0.74); color: #fff; font-size: calc(${px(12)}px * var(--fs, 1)); letter-spacing: 0.08em; border-radius: ${px(4)}px; }

    /* 편집 화면 전용 — 아직 블록이 없을 때 흰 화면 대신 보여 주는 안내 시트 */
    .ndp-placeholder { min-height: ${px(980)}px; background: ${palette.background}; display: flex; flex-direction: column; }
    .ndp-placeholder .ph-media { margin: 0; background: ${primary}; }
    .ndp-placeholder .ph-media img { display: block; width: 100%; max-height: ${px(520)}px; object-fit: cover; }
    .ndp-placeholder .ph-media .ndp-empty { padding: ${px(64)}px ${px(40)}px; color: rgba(255,255,255,0.82); background: ${primary}; }
    .ndp-placeholder .ph-copy { flex: 1; padding: ${px(54)}px ${px(52)}px ${px(60)}px; text-align: center; }
    .ndp-placeholder .ph-copy h1 { margin: ${px(14)}px 0 0; font-size: calc(${px(40)}px * var(--fs, 1)); line-height: 1.34; letter-spacing: -0.03em; font-weight: 800; color: ${ink}; }
    .ndp-placeholder .ph-copy p { margin: ${px(16)}px auto 0; max-width: ${px(620)}px; font-size: calc(${px(19)}px * var(--fs, 1)); line-height: 1.8; color: ${soft(0.62)}; }
    .ndp-placeholder .ph-hint { display: inline-block; margin-top: ${px(30)}px; padding: ${px(14)}px ${px(22)}px; border: 1px dashed ${soft(0.24)}; border-radius: ${px(12)}px; font-size: calc(${px(16)}px * var(--fs, 1)); line-height: 1.7; color: ${soft(0.72)}; background: #ffffff; }
  `;

  const placeholder = Boolean(input.editorMode) && visibleBlocks.length === 0 && !input.onlyBlockIds;
  const body = placeholder
    ? renderPreviewPlaceholder(input, px, input.blocks.length > 0)
    : visibleBlocks.map((block) => renderBlock(block, input, px)).join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${css}</style>
</head>
<body>
<div class="ndp-page${dark ? " ndp-dark" : ""}${input.editorMode ? " ndp-editor" : ""}" id="ndp-page">
${input.watermark ? `<div class="ndp-draft-flag">초안 · 판매 전 검수</div>` : ""}
${body}
</div>
${input.editorMode ? EDITOR_SCRIPT : ""}
</body>
</html>`;
}

/**
 * 아직 블록이 없는 프로젝트의 미리보기.
 * 흰 화면 대신 상품 사진과 제목, 다음에 할 일을 보여 준다. 내보내기(editorMode=false)에는 쓰지 않는다.
 */
function renderPreviewPlaceholder(
  input: RenderInput,
  px: (value: number) => number,
  hiddenOnly: boolean,
): string {
  const photo = input.photos.find((item) => item.role === "hero") ?? input.photos[0] ?? null;
  const src = photo ? input.imageSrc(photo.id) : null;
  return `<section class="ndp-placeholder" data-testid="preview-empty">
${src ? `<figure class="ph-media">${imageTag(src, input.productTitle, "")}</figure>` : ""}
<div class="ph-copy">
<span class="kicker">PREVIEW</span>
<h1>${escapeHtml(input.productTitle)}</h1>
<p>${hiddenOnly ? "지금은 모든 블록이 숨김 상태입니다. ‘직접 편집’에서 다시 보이게 하면 이 미리보기에 바로 나타납니다." : "아직 상세페이지 내용이 없습니다. AI로 초안을 만들면 사진에 맞춘 착용컷·카피·스펙이 이 미리보기에 바로 나타납니다."}</p>
<span class="ph-hint">✏️ 직접 편집 · ✨ AI 명령 · 📤 내보내기 — 화면 아래 버튼으로 이어서 작업하세요.</span>
</div>
</section>`;
}

/** 미리보기 안에서 문구를 클릭하면 편집기 패널의 해당 입력칸으로 연결한다. */
const EDITOR_SCRIPT = `<script>
(function () {
  var tag = document.createElement('div');
  tag.textContent = '클릭해서 수정';
  tag.style.cssText = 'position:fixed;z-index:2147483647;padding:4px 10px;background:#2563eb;color:#fff;font:600 12px/1.4 -apple-system,sans-serif;border-radius:999px;pointer-events:none;opacity:0;transition:opacity .12s;white-space:nowrap;';
  document.body.appendChild(tag);
  var current = null;
  function show(el) {
    var rect = el.getBoundingClientRect();
    tag.style.left = Math.max(6, Math.min(rect.left + 8, window.innerWidth - 96)) + 'px';
    tag.style.top = Math.max(6, rect.top + 6) + 'px';
    tag.style.opacity = '1';
  }
  document.addEventListener('mouseover', function (event) {
    var field = event.target.closest('[data-ndp-field]');
    var block = event.target.closest('[data-block-id]');
    current = field || block;
    if (current) show(current); else tag.style.opacity = '0';
  });
  document.addEventListener('scroll', function () { if (current) show(current); }, true);
  document.addEventListener('mouseout', function (event) {
    if (!current) return;
    if (event.relatedTarget && current.contains(event.relatedTarget)) return;
    current = null;
    tag.style.opacity = '0';
  });
  document.addEventListener('click', function (event) {
    if (document.querySelector('[data-ndp-inline="1"]')) return;
    var target = event.target.closest('[data-ndp-field],[data-block-id]');
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    var block = target.closest('[data-block-id]');
    var field = target.closest('[data-ndp-field]');
    try {
      parent.postMessage({
        source: 'ndp-preview',
        type: 'select-block',
        blockId: block ? block.getAttribute('data-block-id') : null,
        field: field ? field.getAttribute('data-ndp-field') : null
      }, '*');
    } catch (error) {}
  }, true);
  window.addEventListener('message', function (event) {
    var data = event.data || {};
    if (data.type !== 'ndp:highlight') return;
    var previous = document.querySelector('.ndp-selected');
    if (previous) previous.classList.remove('ndp-selected');
    if (!data.blockId) return;
    var next = document.querySelector('[data-block-id="' + data.blockId + '"]');
    if (next) next.classList.add('ndp-selected');
  });

  /* 더블클릭하면 그 자리에서 바로 고친다. 저장은 포커스가 빠지거나 Ctrl+Enter 일 때 한 번만 보낸다. */
  var editing = null;
  function finishEditing(save) {
    if (!editing) return;
    var target = editing;
    editing = null;
    target.removeAttribute('data-ndp-inline');
    target.removeAttribute('contenteditable');
    target.style.outline = '';
    target.style.background = '';
    var value = target.innerText.replace(/\u00a0/g, ' ');
    if (!save) return;
    try {
      parent.postMessage({
        source: 'ndp-preview',
        type: 'inline-edit',
        blockId: target.getAttribute('data-block-id'),
        field: target.getAttribute('data-ndp-field'),
        value: value
      }, '*');
    } catch (error) {}
  }
  document.addEventListener('dblclick', function (event) {
    var field = event.target.closest('[data-ndp-field]');
    if (!field) return;
    event.preventDefault();
    event.stopPropagation();
    if (editing && editing !== field) finishEditing(true);
    editing = field;
    var block = field.closest('[data-block-id]');
    if (block) field.setAttribute('data-block-id', block.getAttribute('data-block-id'));
    field.setAttribute('data-ndp-inline', '1');
    field.setAttribute('contenteditable', 'true');
    field.style.outline = '2px solid #2563eb';
    field.style.background = 'rgba(37,99,235,0.1)';
    field.focus();
    var range = document.createRange();
    range.selectNodeContents(field);
    var selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    tag.style.opacity = '0';
  }, true);
  document.addEventListener('blur', function (event) {
    if (event.target && event.target.getAttribute && event.target.getAttribute('data-ndp-inline') === '1') finishEditing(true);
  }, true);
  document.addEventListener('keydown', function (event) {
    if (!editing) return;
    if (event.key === 'Escape') { event.preventDefault(); finishEditing(false); }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finishEditing(true); }
  }, true);
})();
</script>`;

function imageTag(src: string | null, alt: string, className = ""): string {
  if (!src) return `<div class="ndp-empty">사진 준비 중</div>`;
  return `<img${className ? ` class="${className}"` : ""} src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />`;
}

function blockShell(
  block: AnyBlock,
  inner: string,
  extraClass: string,
  px: (value: number) => number,
): string {
  const style = block.style;
  const background = color(style.backgroundColor, "#ffffff");
  const textColor = color(style.textColor, "#222222");
  const padding = Math.max(0, Math.min(160, style.paddingY));
  const align = style.align === "center" ? "center" : style.align === "right" ? "right" : "left";
  const fontScale = Math.min(1.5, Math.max(0.7, Number(style.fontScale ?? 1) || 1));
  // 표지(hero)는 사진을 화면 폭에 꽉 채우고, 마지막 안내(cta)는 색면을 폭에 꽉 채운다.
  const fullBleed =
    (extraClass.includes("ndp-hero") && !extraClass.includes("ndp-hero-card")) || extraClass.includes("ndp-cta");
  const paddingStyle = fullBleed ? "padding-top:0;padding-bottom:0;" : `padding-top:${px(padding)}px;padding-bottom:${px(padding)}px;`;
  return `<section class="ndp-block ${extraClass}" data-block-id="${escapeHtml(block.id)}" data-block-type="${block.type}" style="background:${background};color:${textColor};--fs:${fontScale};${paddingStyle}text-align:${align}">
${inner}
</section>`;
}

function photoSrc(input: RenderInput, photoId: string | null | undefined): string | null {
  if (!photoId) return null;
  return input.imageSrc(photoId);
}

function renderBlock(block: AnyBlock, input: RenderInput, px: (value: number) => number): string {
  const f = (name: string) => (input.editorMode ? ` data-ndp-field="${escapeHtml(name)}"` : "");
  switch (block.type) {
    case "hero": {
      const image = photoSrc(input, block.data.imagePhotoId);
      const radius = Math.max(0, Math.min(48, Number(block.style.imageRadius ?? 0) || 0));
      if (!image) {
        const inner = `<div class="hero-plain">
          ${block.data.badge ? `<span class="kicker" style="color:${input.palette?.accent ?? input.template.palette.accent}"${f("badge")}>${escapeHtml(block.data.badge)}</span>` : ""}
          <h1${f("heading")}>${escapeHtml(block.data.heading)}</h1>
          ${block.data.subheading ? `<p${f("subheading")}>${escapeHtml(block.data.subheading)}</p>` : ""}
        </div>`;
        return blockShell(block, inner, "ndp-hero", px);
      }
      if (block.style.imageLayout === "card") {
        const inner = `<div class="hero-card">
          <figure class="hero-card-media" style="border-radius:${px(radius)}px">${imageTag(image, block.data.heading)}</figure>
          <div class="hero-card-copy">
            ${block.data.badge ? `<span class="badge"${f("badge")}>${escapeHtml(block.data.badge)}</span>` : ""}
            <h1${f("heading")}>${escapeHtml(block.data.heading)}</h1>
            ${block.data.subheading ? `<p${f("subheading")}>${escapeHtml(block.data.subheading)}</p>` : ""}
          </div>
        </div>`;
        return blockShell(block, inner, "ndp-hero ndp-hero-card", px);
      }
      const inner = `<div class="hero-media">
        <div style="border-radius:${px(radius)}px;overflow:hidden">${imageTag(image, block.data.heading)}</div>
        <div class="hero-shade"></div>
        <div class="hero-copy">
          ${block.data.badge ? `<span class="badge"${f("badge")}>${escapeHtml(block.data.badge)}</span>` : ""}
          <h1${f("heading")}>${escapeHtml(block.data.heading)}</h1>
          ${block.data.subheading ? `<p${f("subheading")}>${escapeHtml(block.data.subheading)}</p>` : ""}
        </div>
      </div>
      <div class="hero-scroll">SCROLL</div>`;
      return blockShell(block, inner, "ndp-hero", px);
    }
    case "hook": {
      const bullets = block.data.bullets.length
        ? `<ul class="hook-list">${block.data.bullets
            .map((item, index) => `<li><span class="dot"></span><span${f(`bullets.${index}`)}>${escapeHtml(item)}</span></li>`)
            .join("")}</ul>`
        : "";
      const detail = block.data.detailBody
        ? `<div class="hook-detail"><h3${f("detailTitle")}>${escapeHtml(block.data.detailTitle || "상세 설명")}</h3><p${f("detailBody")}>${escapeHtml(block.data.detailBody)}</p></div>`
        : "";
      const inner = `<div class="eyebrow"${f("eyebrow")}>${escapeHtml(block.data.eyebrow || "WHY THIS")}</div>
        <h2${f("title")}>${escapeHtml(block.data.title)}</h2>
        ${block.data.body ? `<p class="lead"${f("body")}>${escapeHtml(block.data.body)}</p>` : ""}
        ${bullets}${detail}`;
      return blockShell(block, inner, "ndp-hook", px);
    }
    case "points": {
      const items = block.data.items;
      if (items.length === 0) {
        return blockShell(block, `<div class="section-head"><span class="kicker">POINT</span><h2>${escapeHtml(block.data.title)}</h2></div><div class="ndp-empty">특장점을 입력해 주세요</div>`, "ndp-points", px);
      }
      const head = `<div class="section-head"><span class="kicker">POINT</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>`;
      const rows = items
        .map((item, index) => {
          const image = photoSrc(input, item.photoId);
          const copy = `<div class="point-copy">
            ${item.tag ? `<span class="tag"${f(`items.${index}.tag`)}>${escapeHtml(item.tag)}</span>` : `<span class="tag"${f(`items.${index}.tag`)}>POINT 0${index + 1}</span>`}
            <h3${f(`items.${index}.title`)}>${escapeHtml(item.title)}</h3>
            ${item.body ? `<p${f(`items.${index}.body`)}>${escapeHtml(item.body)}</p>` : ""}
          </div>`;
          if (!image) return `<div class="point-text-only">${copy}</div>`;
          return `<div class="point-row ${index % 2 === 1 ? "reverse" : ""}"><figure>${imageTag(image, item.title)}</figure>${copy}</div>`;
        })
        .join("");
      return blockShell(block, `${head}${rows}`, "ndp-points", px);
    }
    case "gallery": {
      const kicker = block.data.kicker?.trim() || "GALLERY";
      if (block.data.items.length === 0) {
        return blockShell(block, `<div class="section-head"><span class="kicker">${escapeHtml(kicker)}</span><h2>${escapeHtml(block.data.title)}</h2></div><div class="ndp-empty">사진을 추가해 주세요</div>`, "ndp-gallery", px);
      }
      const head = `<div class="section-head"><span class="kicker">${escapeHtml(kicker)}</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>`;
      const figures = block.data.items.map((item, index) => {
        const image = photoSrc(input, item.photoId);
        const shot = `<figure class="shot">
          ${imageTag(image, item.caption || "상품 사진")}
          ${item.caption ? `<figcaption${f(`items.${index}.caption`)}>${escapeHtml(item.caption)}</figcaption>` : ""}
        </figure>`;
        if (index < 2) return shot;
        return shot;
      });
      const lead = figures.slice(0, 2).join("");
      const rest = figures.slice(2);
      const grid = rest.length > 0 ? `<div class="shot-grid">${rest.join("")}</div>` : "";
      return blockShell(block, `${head}${lead}${grid}`, "ndp-gallery", px);
    }
    case "usage": {
      const steps = block.data.steps;
      if (steps.length === 0) {
        return blockShell(block, `<div class="section-head"><span class="kicker">HOW TO</span><h2>${escapeHtml(block.data.title)}</h2></div><div class="ndp-empty">사용법을 입력해 주세요</div>`, "ndp-usage", px);
      }
      const list = `<ol class="step-list">${steps
        .map((step, index) => `<li><span class="num">${String(index + 1).padStart(2, "0")}</span><span class="text"${f(`steps.${index}`)}>${escapeHtml(step)}</span></li>`)
        .join("")}</ol>`;
      const note = block.data.note ? `<div class="styling-quote"${f("note")}>${escapeHtml(block.data.note)}</div>` : "";
      return blockShell(block, `<div class="section-head"><span class="kicker">HOW TO</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${list}${note}`, "ndp-usage", px);
    }
    case "spec": {
      if (block.data.rows.length === 0) {
        return blockShell(block, `<div class="section-head"><span class="kicker">DETAIL</span><h2>${escapeHtml(block.data.title)}</h2></div><div class="ndp-empty">상품 정보를 입력해 주세요</div>`, "ndp-spec", px);
      }
      const rows = `<table class="spec-table"><tbody>${block.data.rows
        .map((row, index) => `<tr><th scope="row"${f(`rows.${index}.label`)}>${escapeHtml(row.label)}</th><td${f(`rows.${index}.value`)}>${escapeHtml(row.value)}</td></tr>`)
        .join("")}</tbody></table>`;
      return blockShell(block, `<div class="section-head"><span class="kicker">DETAIL</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${rows}`, "ndp-spec", px);
    }
    case "components": {
      const list = block.data.items.length
        ? `<ul class="check-list">${block.data.items.map((item, index) => `<li${f(`items.${index}`)}>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      const cautions = block.data.cautions.length
        ? `<div class="caution-box"><h3>CHECK POINT</h3>${block.data.cautions.map((item, index) => `<p${f(`cautions.${index}`)}>${escapeHtml(item)}</p>`).join("")}</div>`
        : "";
      const empty = !list && !cautions ? `<div class="ndp-empty">구성품·주의사항을 입력해 주세요</div>` : "";
      return blockShell(block, `<div class="section-head"><span class="kicker">WHAT'S IN</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${list}${cautions}${empty}`, "ndp-components", px);
    }
    case "banner": {
      const image = photoSrc(input, block.data.imagePhotoId);
      const label = block.data.name || "고정 배너";
      if (!image) {
        return blockShell(block, `<div class="ndp-empty">배너 이미지를 붙여 주세요</div>`, "ndp-banner", px);
      }
      const figure = `<figure>${imageTag(image, label)}</figure>`;
      const inner = block.data.linkUrl
        ? `<a href="${escapeHtml(block.data.linkUrl)}" target="_blank" rel="noopener">${figure}</a>`
        : figure;
      return blockShell(block, inner, "ndp-banner", px);
    }
    case "faq": {
      const qa = block.data.items
        .map(
          (item, index) => `<div class="qa"><div class="q"><span class="mark">Q.</span><span${f(`items.${index}.q`)}>${escapeHtml(item.q)}</span></div><div class="a"${f(`items.${index}.a`)}>${escapeHtml(item.a)}</div></div>`,
        )
        .join("");
      const notices = [
        block.data.shipping ? `<div class="notice-card"><strong>배송 안내</strong><p${f("shipping")}>${escapeHtml(block.data.shipping)}</p></div>` : "",
        block.data.exchange ? `<div class="notice-card"><strong>교환·반품 안내</strong><p${f("exchange")}>${escapeHtml(block.data.exchange)}</p></div>` : "",
      ].join("");
      const inner = `<div class="section-head"><span class="kicker">Q&amp;A</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${qa}${notices ? `<div class="notice-grid">${notices}</div>` : ""}`;
      return blockShell(block, inner, "ndp-faq", px);
    }
    case "problem": {
      const causes = block.data.causes.length
        ? `<div class="cause-grid">${block.data.causes
            .map(
              (cause, index) =>
                `<div class="cause-card"><span class="num">0${index + 1}</span><h3${f(`causes.${index}.title`)}>${escapeHtml(cause.title)}</h3>${
                  cause.body ? `<p${f(`causes.${index}.body`)}>${escapeHtml(cause.body)}</p>` : ""
                }</div>`,
            )
            .join("")}</div>`
        : "";
      const inner = `<div class="section-head"><span class="kicker">PROBLEM</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${
        block.data.body ? `<div class="lead-copy"${f("body")}>${escapeHtml(block.data.body)}</div>` : ""
      }${causes}`;
      return blockShell(block, inner, "ndp-problem", px);
    }
    case "story": {
      const image = photoSrc(input, block.data.photoId);
      const photo = image ? `<figure class="story-photo">${imageTag(image, block.data.title || "사용 모습")}</figure>` : "";
      const turn = block.data.turn ? `<div class="story-turn"${f("turn")}>${escapeHtml(block.data.turn)}</div>` : "";
      const inner = `<div class="section-head"><span class="kicker">STORY</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>
        <div class="story-split">
          <div class="story-panel before"><span class="label"${f("beforeLabel")}>${escapeHtml(block.data.beforeLabel)}</span><p${f("beforeBody")}>${escapeHtml(block.data.beforeBody)}</p></div>
          <div class="story-panel after"><span class="label"${f("afterLabel")}>${escapeHtml(block.data.afterLabel)}</span><p${f("afterBody")}>${escapeHtml(block.data.afterBody)}</p></div>
        </div>
        ${turn}${photo}`;
      return blockShell(block, inner, "ndp-story", px);
    }
    case "proof": {
      const highlights = block.data.highlights.length
        ? `<div class="proof-grid">${block.data.highlights
            .map((item, index) => `<div class="proof-card"><span class="mark">✓</span><p${f(`highlights.${index}`)}>${escapeHtml(item)}</p></div>`)
            .join("")}</div>`
        : "";
      const quotes = block.data.quotes.length
        ? `<div class="quote-list">${block.data.quotes
            .map(
              (quote, index) =>
                `<div class="quote"><p${f(`quotes.${index}.quote`)}>“${escapeHtml(quote.quote)}”</p>${
                  quote.author ? `<div class="author"${f(`quotes.${index}.author`)}>${escapeHtml(quote.author)}</div>` : ""
                }</div>`,
            )
            .join("")}</div>`
        : "";
      const empty = !highlights && !quotes ? `<div class="ndp-empty">확인 포인트를 입력해 주세요</div>` : "";
      const inner = `<div class="section-head"><span class="kicker">PROOF</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2>${
        block.data.body ? `<p${f("body")}>${escapeHtml(block.data.body)}</p>` : ""
      }</div>${highlights}${quotes}${empty}`;
      return blockShell(block, inner, "ndp-proof", px);
    }
    case "authority": {
      const who =
        block.data.name || block.data.role
          ? `<div class="who"><strong${f("name")}>${escapeHtml(block.data.name)}</strong><span${f("role")}>${escapeHtml(block.data.role)}</span></div>`
          : "";
      const points = block.data.points.length
        ? `<ul class="authority-points">${block.data.points.map((item, index) => `<li${f(`points.${index}`)}>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      const inner = `<div class="section-head"><span class="kicker">BRAND</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>
        <div class="authority-card">${who}${block.data.body ? `<p class="body"${f("body")}>${escapeHtml(block.data.body)}</p>` : ""}${points}</div>`;
      return blockShell(block, inner, "ndp-authority", px);
    }
    case "risk": {
      const items = block.data.items.length
        ? `<div class="risk-grid">${block.data.items
            .map(
              (item, index) =>
                `<div class="risk-card"><span class="shield">CHECK 0${index + 1}</span><h3${f(`items.${index}.title`)}>${escapeHtml(item.title)}</h3>${
                  item.body ? `<p${f(`items.${index}.body`)}>${escapeHtml(item.body)}</p>` : ""
                }</div>`,
            )
            .join("")}</div>`
        : "";
      const note = block.data.note ? `<div class="risk-note"${f("note")}>${escapeHtml(block.data.note)}</div>` : "";
      const inner = `<div class="section-head"><span class="kicker">GUARANTEE</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2>${
        block.data.body ? `<p${f("body")}>${escapeHtml(block.data.body)}</p>` : ""
      }</div>${items}${note}`;
      return blockShell(block, inner, "ndp-risk", px);
    }
    case "compare": {
      if (block.data.rows.length === 0) {
        return blockShell(block, `<div class="section-head"><span class="kicker">COMPARE</span><h2>${escapeHtml(block.data.title)}</h2></div><div class="ndp-empty">비교 항목을 입력해 주세요</div>`, "ndp-compare", px);
      }
      const rows = `<table class="compare-table"><colgroup><col style="width:26%" /><col /><col /></colgroup><thead><tr><th scope="col">항목</th><th scope="col"><span${f("beforeLabel")}>${escapeHtml(block.data.beforeLabel)}</span></th><th scope="col" class="after-col"><span${f("afterLabel")}>${escapeHtml(block.data.afterLabel)}</span></th></tr></thead><tbody>${block.data.rows
        .map(
          (row, index) =>
            `<tr><td class="point"${f(`rows.${index}.point`)}>${escapeHtml(row.point)}</td><td class="before"${f(`rows.${index}.before`)}>${escapeHtml(row.before)}</td><td class="after"${f(`rows.${index}.after`)}>${escapeHtml(row.after)}</td></tr>`,
        )
        .join("")}</tbody></table>`;
      const inner = `<div class="section-head"><span class="kicker">COMPARE</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>${rows}`;
      return blockShell(block, inner, "ndp-compare", px);
    }
    case "filter": {
      const yes = block.data.recommend.length
        ? `<ul>${block.data.recommend.map((item, index) => `<li${f(`recommend.${index}`)}>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      const no = block.data.caution.length
        ? `<ul>${block.data.caution.map((item, index) => `<li${f(`caution.${index}`)}>${escapeHtml(item)}</li>`).join("")}</ul>`
        : "";
      const inner = `<div class="section-head"><span class="kicker">FOR YOU</span><h2${f("title")}>${escapeHtml(block.data.title)}</h2></div>
        <div class="filter-grid">
          <div class="filter-col yes"><h3${f("recommendTitle")}>${escapeHtml(block.data.recommendTitle)}</h3>${yes}</div>
          <div class="filter-col no"><h3${f("cautionTitle")}>${escapeHtml(block.data.cautionTitle)}</h3>${no}</div>
        </div>`;
      return blockShell(block, inner, "ndp-filter", px);
    }
    case "cta": {
      const inner = `<div class="cta-inner">
        <h2${f("title")}>${escapeHtml(block.data.title)}</h2>
        ${block.data.body ? `<p${f("body")}>${escapeHtml(block.data.body)}</p>` : ""}
        <div class="cta-button"${f("buttonLabel")}>${escapeHtml(block.data.buttonLabel)}</div>
        ${block.data.note ? `<div class="cta-note"${f("note")}>${escapeHtml(block.data.note)}</div>` : ""}
      </div>`;
      return blockShell(block, inner, "ndp-cta", px);
    }
    default:
      return "";
  }
}

/** 검수·편집 화면에서 블록 이름을 보여 줄 때 쓴다. */
export function blockLabel(block: AnyBlock): string {
  return BLOCK_LABEL[block.type] ?? block.type;
}

export function photoRoleLabel(photo: Photo): string {
  return PHOTO_ROLE_LABEL[photo.role];
}

export function snippetForBlock(block: AnyBlock): string {
  switch (block.type) {
    case "hero":
      return block.data.heading;
    case "hook":
      return block.data.title;
    case "points":
      return block.data.title;
    case "gallery":
      return block.data.title;
    case "usage":
      return block.data.title;
    case "spec":
      return block.data.title;
    case "problem":
      return block.data.title;
    case "story":
      return block.data.title;
    case "proof":
      return block.data.title;
    case "authority":
      return block.data.title;
    case "risk":
      return block.data.title;
    case "compare":
      return block.data.title;
    case "filter":
      return block.data.title;
    case "cta":
      return block.data.title;
    case "components":
      return block.data.title;
    case "faq":
      return block.data.title;
    default:
      return "";
  }
}
