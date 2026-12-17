import { z } from "zod";
import { config } from "@/lib/config";
import type { BrandKit, Fact } from "@/lib/domain/types";
import type { Template } from "@/lib/domain/templates";
import { findUnexplainedClaims } from "@/lib/domain/facts";
import {
  geminiText,
  openaiChat,
  withProviderChain,
  type ChainResult,
  type GeminiPart,
  type OpenAIPart,
} from "./providers";
import type { ProductAnalysis } from "./productAnalysis";
import { buildCategoryPlan } from "@/lib/domain/productCategory";
import { journeyPromptBlock } from "@/lib/domain/persuasion";

/**
 * 한국 쇼핑몰(쿠팡·스마트스토어·무신사) 톤의 세일즈 카피를 만든다.
 * - 검수 규칙과 충돌하지 않도록 수치·최상급·인증 표현을 쓰지 않는다.
 * - 만들어 낸 뒤 한 번 더 정리(sanitize)해서 근거 없는 주장을 남기지 않는다.
 */

export interface SalesCopy {
  hero: { badge: string; headline: string; subheading: string };
  hook: { eyebrow: string; title: string; body: string; bullets: string[]; detailTitle: string; detailBody: string };
  points: { tag: string; title: string; body: string }[];
  usage: { title: string; steps: string[] };
  styling: { title: string; body: string };
  spec: { label: string; value: string }[];
  components: string[];
  cautions: string[];
  faq: { q: string; a: string }[];
  shipping: string;
  exchange: string;
  keywords: string[];
  /** 13섹션 설득 구조의 나머지 섹션 — 없으면 분석 결과로 기본값을 채운다. */
  persuasion?: PersuasionCopy;
}

/**
 * 13섹션 설득 구조 중 카피가 필요한 섹션.
 * hero·hook(pain)·points(benefits)·usage(how)·gallery(solution 제목)는 기존 키를 그대로 쓴다.
 */
export interface PersuasionCopy {
  problem: { title: string; body: string; causes: { title: string; body: string }[] };
  story: {
    title: string;
    beforeLabel: string;
    beforeBody: string;
    afterLabel: string;
    afterBody: string;
    turn: string;
  };
  solution: { title: string };
  proof: { title: string; body: string; highlights: string[] };
  authority: { title: string; body: string; name: string; role: string; points: string[] };
  compare: {
    title: string;
    beforeLabel: string;
    afterLabel: string;
    rows: { point: string; before: string; after: string }[];
  };
  filter: {
    title: string;
    recommendTitle: string;
    recommend: string[];
    cautionTitle: string;
    caution: string[];
  };
  risk: { title: string; body: string; items: { title: string; body: string }[]; note: string };
  cta: { title: string; body: string; buttonLabel: string; note: string };
}

const persuasionSchema = z.object({
  problem: z.object({
    title: z.string().max(80).default(""),
    body: z.string().max(600).default(""),
    causes: z
      .array(z.object({ title: z.string().max(60).default(""), body: z.string().max(300).default("") }))
      .max(4)
      .default([]),
  }),
  story: z.object({
    title: z.string().max(80).default(""),
    beforeLabel: z.string().max(24).default("BEFORE"),
    beforeBody: z.string().max(400).default(""),
    afterLabel: z.string().max(24).default("AFTER"),
    afterBody: z.string().max(400).default(""),
    turn: z.string().max(200).default(""),
  }),
  solution: z.object({ title: z.string().max(80).default("") }),
  proof: z.object({
    title: z.string().max(80).default(""),
    body: z.string().max(600).default(""),
    highlights: z.array(z.string().max(120)).max(5).default([]),
  }),
  authority: z.object({
    title: z.string().max(80).default(""),
    body: z.string().max(600).default(""),
    name: z.string().max(40).default(""),
    role: z.string().max(60).default(""),
    points: z.array(z.string().max(120)).max(5).default([]),
  }),
  compare: z.object({
    title: z.string().max(80).default(""),
    beforeLabel: z.string().max(24).default("흔히 겪는 경우"),
    afterLabel: z.string().max(24).default("이 제품"),
    rows: z
      .array(
        z.object({
          point: z.string().max(40).default(""),
          before: z.string().max(160).default(""),
          after: z.string().max(160).default(""),
        }),
      )
      .max(6)
      .default([]),
  }),
  filter: z.object({
    title: z.string().max(80).default(""),
    recommendTitle: z.string().max(40).default("이런 분께 맞아요"),
    recommend: z.array(z.string().max(120)).max(4).default([]),
    cautionTitle: z.string().max(40).default("이런 분은 천천히 보세요"),
    caution: z.array(z.string().max(120)).max(4).default([]),
  }),
  risk: z.object({
    title: z.string().max(80).default(""),
    body: z.string().max(400).default(""),
    items: z
      .array(z.object({ title: z.string().max(60).default(""), body: z.string().max(300).default("") }))
      .max(4)
      .default([]),
    note: z.string().max(300).default(""),
  }),
  cta: z.object({
    title: z.string().max(80).default(""),
    body: z.string().max(400).default(""),
    buttonLabel: z.string().max(30).default("장바구니 담기"),
    note: z.string().max(200).default(""),
  }),
});

const copySchema = z.object({
  hero: z.object({ badge: z.string().max(40).default(""), headline: z.string().min(2).max(120), subheading: z.string().max(300).default("") }),
  hook: z.object({ eyebrow: z.string().max(40).default("WHY THIS"), title: z.string().min(2).max(120), body: z.string().max(600).default(""), bullets: z.array(z.string().max(120)).max(5).default([]), detailTitle: z.string().max(60).default("상세 설명"), detailBody: z.string().max(1100).default("") }),
  points: z.array(z.object({ tag: z.string().max(20).default(""), title: z.string().min(1).max(80), body: z.string().max(400).default("") })).min(1).max(6),
  usage: z.object({ title: z.string().max(60).default("사용 방법"), steps: z.array(z.string().max(300)).max(8).default([]) }),
  styling: z.object({ title: z.string().max(60).default(""), body: z.string().max(600).default("") }),
  spec: z.array(z.object({ label: z.string().max(40), value: z.string().max(160) })).max(20).default([]),
  components: z.array(z.string().max(120)).max(12).default([]),
  cautions: z.array(z.string().max(200)).max(12).default([]),
  faq: z.array(z.object({ q: z.string().max(160), a: z.string().max(600) })).max(8).default([]),
  shipping: z.string().max(400).default(""),
  exchange: z.string().max(400).default(""),
  keywords: z.array(z.string().max(30)).max(20).default([]),
  persuasion: persuasionSchema.optional(),
});

export const COPY_SYSTEM = [
  "너는 한국 이커머스 상세페이지 카피라이터다. 쿠팡·스마트스토어·무신사에서 실제로 잘 팔리는 상품 상세페이지 문장을 쓴다.",
  "말투: 과장 없이 담백하지만 구매 욕구를 자극하는 존댓말. 짧은 문장, 구체적인 장면, 고객의 고민을 먼저 짚는다.",
  "절대 규칙:",
  "1) 숫자+단위(예: 500ml, 30cm, 2개, 3년)를 쓰지 않는다. 승인된 사실에 있는 값만 그대로 쓸 수 있다.",
  "2) 최고·최초·1위·100%·완벽·유일·전국·특허·인증·보증·항균·살균·친환경·무료배송·당일배송 같은 표현을 쓰지 않는다.",
  "3) 보이지 않는 성분·원산지·효능·수상·리뷰 수를 만들지 않는다.",
  "4) '확인 필요', '입력해 주세요', '미확인' 같은 자리표시 문구를 쓰지 않는다.",
  "5) 각 항목은 주어진 글자 수 제한을 지키고, 같은 문장을 반복하지 않는다.",
  "구성:",
  "- hero.headline: 스크롤을 멈추게 하는 한 줄(20자 내외). 상품의 쓰임이 머릿속에 그려지는 문장.",
  "- hero.subheading: 누구에게 왜 필요한지 한두 문장.",
  "- hook: 고객의 하루/고민을 짚는 공감 섹션. title(20자 내외), body(2~3문장), bullets(짧은 공감 포인트 3개), detailTitle(예: '이 가방 하나로 하루가 달라집니다'), detailBody(상품을 자세히 설명하는 3~5문장 — 소재감, 수납, 착용감, 마감, 관리법을 구체적으로).",
  "- points: 핵심 특장점 3~4개. tag(2~6자: MATERIAL, DETAIL, DAILY 등), title(15자 내외), body(1~2문장, 소재·마감·사용감 중심).",
  "- usage.steps: 실제 사용/착용 순서 3~5단계.",
  "- styling: 어떤 옷·공간·상황에 어울리는지 활용 가이드.",
  "- spec: 사진에서 확인되거나 사실로 주어진 항목만. 없으면 빈 배열.",
  "- components: 구성품. 모르면 빈 배열. cautions: 세탁·보관 등 일반적인 주의 2~3개.",
  "- faq: 실제 구매자가 물을 질문 3~4개와 답. 사이즈·소재·관리·배송 관련. 배송/교환은 판매처 정책에 따라 달라질 수 있다고 안내.",
  "",
  "이 상세페이지는 한국형 13섹션 설득 구조를 따른다. 아래 섹션 지침대로 persuasion 객체를 채운다.",
  journeyPromptBlock(),
  "",
  "추가 금지 사항(법과 신뢰 문제):",
  "- proof.quotes(실제 후기)는 네가 쓰지 않는다. 비워 둔다. highlights 에는 사진에서 확인되는 특징만 적는다.",
  "- 비교(compare)의 before 는 '흔히 겪는 상황'만 쓴다. 특정 브랜드·경쟁 제품을 지목해 깎아내리지 않는다.",
  "- filter.caution(맞지 않는 경우)은 솔직하게 2~3개 쓴다. 모두에게 좋은 제품처럼 쓰지 않는다.",
  "- risk 의 기간·조건 숫자는 승인된 사실에 있을 때만 쓴다. 없으면 '판매처 안내 확인'으로 쓴다.",
  "- cta 에 가짜 마감·재고·할인율을 쓰지 않는다.",
  '반환 JSON: {"hero":{"badge":"","headline":"","subheading":""},"hook":{"eyebrow":"","title":"","body":"","bullets":[],"detailTitle":"","detailBody":""},"points":[{"tag":"","title":"","body":""}],"usage":{"title":"","steps":[]},"styling":{"title":"","body":""},"spec":[{"label":"","value":""}],"components":[],"cautions":[],"faq":[{"q":"","a":""}],"shipping":"","exchange":"","keywords":[],"persuasion":{"problem":{"title":"","body":"","causes":[{"title":"","body":""}]},"story":{"title":"","beforeLabel":"BEFORE","beforeBody":"","afterLabel":"AFTER","afterBody":"","turn":""},"solution":{"title":""},"proof":{"title":"","body":"","highlights":[]},"authority":{"title":"","body":"","name":"","role":"","points":[]},"compare":{"title":"","beforeLabel":"흔히 겪는 경우","afterLabel":"이 제품","rows":[{"point":"","before":"","after":""}]},"filter":{"title":"","recommendTitle":"","recommend":[],"cautionTitle":"","caution":[]},"risk":{"title":"","body":"","items":[{"title":"","body":""}],"note":""},"cta":{"title":"","body":"","buttonLabel":"","note":""}}}',
].join("\n");

const CLAIM_REPLACEMENTS: [RegExp, string][] = [
  [/최고급|최고의|최고/g, "만족스러운"],
  [/최초의|최초/g, "새로운"],
  [/국내\s*1위|1위/g, "많이 찾는"],
  [/100%/g, "빈틈없이"],
  [/완벽한|완벽/g, "깔끔한"],
  [/유일한|유일/g, "독특한"],
  [/특허\s*출원|특허/g, "자체 설계"],
  [/인증\s*획득|인증/g, "확인된"],
  [/보증합니다|보증/g, "책임집니다"],
  [/항균|살균/g, "깨끗하게 관리되는"],
  [/친환경/g, "오래 쓰는"],
  [/무료배송/g, "배송비 안내 확인"],
  [/당일배송|즉시배송/g, "빠른 발송"],
  [/파격|반값/g, "합리적인"],
  [/효능|치료|재생/g, "관리"],
];

const NUMBER_UNIT = /(\d+(?:[.,]\d+)?)\s*(ml|mL|ML|L|g|kg|cm|mm|m|시간|분|초|W|V|mAh|GB|TB|개|매|장|%|원|년|개월|회|중|겹|단)/g;

const PLACEHOLDERS = ["확인 필요", "입력해 주세요", "미확인"];

function approvedText(facts: Fact[], brandKit: BrandKit | null): string {
  return [
    ...facts.filter((fact) => fact.status === "approved").map((fact) => `${fact.value} ${fact.unit ?? ""}`),
    brandKit?.commonNotices ?? "",
  ]
    .join(" ")
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** 근거 없는 수치·최상급 표현을 지운다. 승인된 사실에 있는 값은 그대로 둔다. */
export function sanitizeCopyText(text: string, approved: string): string {
  let output = text;
  for (const [pattern, replacement] of CLAIM_REPLACEMENTS) output = output.replace(pattern, replacement);
  output = output.replace(NUMBER_UNIT, (match) => {
    const compact = match.replace(/\s+/g, "").toLowerCase();
    return approved.includes(compact) ? match : "";
  });
  for (const marker of PLACEHOLDERS) output = output.split(marker).join("");
  return output
    .replace(/\s{2,}/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}

function clip(value: string, max: number): string {
  const text = value.trim();
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}

function sanitizePersuasion(persuasion: PersuasionCopy, text: (value: string) => string): PersuasionCopy {
  const clipAll = (items: string[], max: number) =>
    items.map((item) => clip(text(item), max)).filter(Boolean);
  return {
    problem: {
      title: clip(text(persuasion.problem.title), 80),
      body: clip(text(persuasion.problem.body), 600),
      causes: persuasion.problem.causes
        .map((cause) => ({ title: clip(text(cause.title), 60), body: clip(text(cause.body), 300) }))
        .filter((cause) => cause.title)
        .slice(0, 4),
    },
    story: {
      title: clip(text(persuasion.story.title), 80),
      beforeLabel: clip(text(persuasion.story.beforeLabel) || "BEFORE", 24),
      beforeBody: clip(text(persuasion.story.beforeBody), 400),
      afterLabel: clip(text(persuasion.story.afterLabel) || "AFTER", 24),
      afterBody: clip(text(persuasion.story.afterBody), 400),
      turn: clip(text(persuasion.story.turn), 200),
    },
    solution: { title: clip(text(persuasion.solution.title), 80) },
    proof: {
      title: clip(text(persuasion.proof.title), 80),
      body: clip(text(persuasion.proof.body), 600),
      highlights: clipAll(persuasion.proof.highlights, 120).slice(0, 5),
    },
    authority: {
      title: clip(text(persuasion.authority.title), 80),
      body: clip(text(persuasion.authority.body), 600),
      name: clip(text(persuasion.authority.name), 40),
      role: clip(text(persuasion.authority.role), 60),
      points: clipAll(persuasion.authority.points, 120).slice(0, 5),
    },
    compare: {
      title: clip(text(persuasion.compare.title), 80),
      beforeLabel: clip(text(persuasion.compare.beforeLabel) || "흔히 겪는 경우", 24),
      afterLabel: clip(text(persuasion.compare.afterLabel) || "이 제품", 24),
      rows: persuasion.compare.rows
        .map((row) => ({
          point: clip(text(row.point), 40),
          before: clip(text(row.before), 160),
          after: clip(text(row.after), 160),
        }))
        .filter((row) => row.point && row.after)
        .slice(0, 6),
    },
    filter: {
      title: clip(text(persuasion.filter.title), 80),
      recommendTitle: clip(text(persuasion.filter.recommendTitle) || "이런 분께 맞아요", 40),
      recommend: clipAll(persuasion.filter.recommend, 120).slice(0, 4),
      cautionTitle: clip(text(persuasion.filter.cautionTitle) || "이런 분은 천천히 보세요", 40),
      caution: clipAll(persuasion.filter.caution, 120).slice(0, 4),
    },
    risk: {
      title: clip(text(persuasion.risk.title), 80),
      body: clip(text(persuasion.risk.body), 400),
      items: persuasion.risk.items
        .map((item) => ({ title: clip(text(item.title), 60), body: clip(text(item.body), 300) }))
        .filter((item) => item.title)
        .slice(0, 4),
      note: clip(text(persuasion.risk.note), 300),
    },
    cta: {
      title: clip(text(persuasion.cta.title), 80),
      body: clip(text(persuasion.cta.body), 400),
      buttonLabel: clip(text(persuasion.cta.buttonLabel) || "장바구니 담기", 30),
      note: clip(text(persuasion.cta.note), 200),
    },
  };
}

export function sanitizeCopy(copy: SalesCopy, facts: Fact[], brandKit: BrandKit | null): SalesCopy {
  const approved = approvedText(facts, brandKit);
  const text = (value: string) => sanitizeCopyText(value, approved);
  return {
    hero: {
      badge: clip(text(copy.hero.badge), 40),
      headline: clip(text(copy.hero.headline), 100),
      subheading: clip(text(copy.hero.subheading), 300),
    },
    hook: {
      eyebrow: clip(text(copy.hook.eyebrow) || "WHY THIS", 40),
      title: clip(text(copy.hook.title), 100),
      body: clip(text(copy.hook.body), 600),
      bullets: copy.hook.bullets.map((item) => clip(text(item), 120)).filter(Boolean).slice(0, 5),
      detailTitle: clip(text(copy.hook.detailTitle ?? "상세 설명"), 60),
      detailBody: clip(text(copy.hook.detailBody ?? ""), 1100),
    },
    points: copy.points
      .map((item) => ({
        tag: clip(text(item.tag), 20),
        title: clip(text(item.title), 80),
        body: clip(text(item.body), 400),
      }))
      .filter((item) => item.title)
      .slice(0, 4),
    usage: {
      title: clip(text(copy.usage.title) || "사용 방법", 60),
      steps: copy.usage.steps.map((step) => clip(text(step), 300)).filter(Boolean).slice(0, 8),
    },
    styling: { title: clip(text(copy.styling.title), 60), body: clip(text(copy.styling.body), 600) },
    spec: copy.spec.map((row) => ({ label: clip(text(row.label), 40), value: clip(text(row.value), 160) })).filter((row) => row.label && row.value).slice(0, 20),
    components: copy.components.map((item) => clip(text(item), 120)).filter(Boolean).slice(0, 12),
    cautions: copy.cautions.map((item) => clip(text(item), 200)).filter(Boolean).slice(0, 12),
    faq: copy.faq.map((item) => ({ q: clip(text(item.q), 160), a: clip(text(item.a), 600) })).filter((item) => item.q && item.a).slice(0, 8),
    shipping: clip(text(copy.shipping), 400),
    exchange: clip(text(copy.exchange), 400),
    keywords: copy.keywords.map((item) => clip(text(item), 30)).filter(Boolean).slice(0, 20),
    persuasion: copy.persuasion ? sanitizePersuasion(copy.persuasion, text) : undefined,
  };
}

function parseJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("카피 응답에서 JSON 을 찾지 못했습니다.");
  return JSON.parse(candidate.slice(start, end + 1));
}

function factLines(facts: Fact[]): string {
  const approved = facts.filter((fact) => fact.status === "approved");
  if (approved.length === 0) return "(승인된 사실 없음 — 사진에서 확인되는 특징만 서술)";
  return approved.map((fact) => `- ${fact.label}: ${fact.value}${fact.unit ? ` ${fact.unit}` : ""}`).join("\n");
}

export interface CopyInput {
  analysis: ProductAnalysis;
  facts: Fact[];
  template: Template;
  brandKit: BrandKit | null;
  productTitle: string;
}

export interface CopyResult extends SalesCopy {
  provider: string;
  model: string;
  attempts: ChainResult<SalesCopy>["attempts"];
  warnings: string[];
}

function buildUserPrompt(input: CopyInput): string {
  const { analysis } = input;
  const plan = buildCategoryPlan(analysis);
  const sellerNotes = input.facts
    .filter((fact) => fact.status === "approved" && ["description", "price", "name", "brand"].includes(fact.kind))
    .map((fact) => `- ${fact.label}: ${fact.value}${fact.unit ? ` ${fact.unit}` : ""}`)
    .join("\n");
  return [
    `상품명(판매자 입력): ${input.productTitle}`,
    `카테고리: ${analysis.category} / ${analysis.productType}`,
    `상품 성격: ${plan.categoryLabel}`,
    `사용 장면 지침: ${plan.copyGuidance}`,
    `대상 고객: ${analysis.targetCustomer}`,
    `색상: ${analysis.colors.join(", ") || "-"}`,
    `겉보기 소재: ${analysis.materials.join(", ") || "-"}`,
    `보이는 디테일: ${analysis.details.join(" / ") || "-"}`,
    `분위기 키워드: ${analysis.styleKeywords.join(", ") || "-"}`,
    `사용 장면: ${analysis.usageScenes.join(" / ") || "-"}`,
    `사진에서 확인된 특징: ${analysis.sellingPoints.join(" / ") || "-"}`,
    `주의: ${analysis.cautions.join(" / ") || "-"}`,
    sellerNotes ? `\n판매자가 직접 입력한 내용(이 내용을 최우선으로 반영):\n${sellerNotes}` : "",
    "",
    "승인된 사실(이 값만 숫자로 쓸 수 있음):",
    factLines(input.facts),
    "",
    `템플릿 톤: ${input.template.name} — ${input.template.description}`,
    input.brandKit ? `브랜드 톤: ${input.brandKit.tone || "담백함"} / 금칙어: ${input.brandKit.bannedWords.join(", ") || "없음"}` : "브랜드 키트 없음",
    "",
    "위 정보로 상세페이지 카피 JSON 을 만들어 주세요.",
    `섹션 제목 제안: 사용법 「${plan.usageTitle}」 / 갤러리 「${plan.galleryTitle}」 — 상품 성격에 맞게 다듬어도 좋다.`,
    plan.includePerson
      ? "사람이 착용·소지하는 상품입니다. 착용 장면과 스타일링을 구체적으로 씁니다."
      : "사람이 제품을 들어 보이는 장면 대신, 실제 사용 환경(장착·설치·섭취·사용 공간)을 구체적으로 씁니다.",
  ].join("\n");
}

export async function generateSalesCopy(input: CopyInput, signal?: AbortSignal): Promise<CopyResult> {
  if (config.aiMock) {
    const { MOCK_COPY } = await import("./mock");
    return {
      ...sanitizeCopy(MOCK_COPY, input.facts, input.brandKit),
      provider: "mock",
      model: "mock",
      attempts: [{ provider: "gemini", model: "mock", ok: true, ms: 1 }],
      warnings: ["테스트용 고정 카피(NDP_AI_MOCK=1)입니다."],
    };
  }
  const user = buildUserPrompt(input);
  const chain = await withProviderChain<SalesCopy>(async (provider) => {
    let text: string;
    let model: string;
    if (provider === "gemini") {
      model = config.geminiTextModel;
      const parts: GeminiPart[] = [{ text: user }];
      text = await geminiText({
        model,
        system: COPY_SYSTEM,
        parts,
        temperature: 0.75,
        json: true,
        signal,
        timeoutMs: 90_000,
      });
    } else {
      model = config.openaiTextModel;
      const parts: OpenAIPart[] = [{ type: "text", text: user }];
      text = await openaiChat({
        model,
        system: COPY_SYSTEM,
        parts,
        temperature: 0.75,
        json: true,
        signal,
        timeoutMs: 90_000,
      });
    }
    const parsed = copySchema.parse(parseJson(text));
    return { value: sanitizeCopy(parsed as SalesCopy, input.facts, input.brandKit), model };
  });

  const warnings: string[] = [];
  const approved = input.facts.filter((fact) => fact.status === "approved");
  const checkText = [
    chain.value.hero.headline,
    chain.value.hero.subheading,
    chain.value.hook.title,
    chain.value.hook.body,
    ...chain.value.points.flatMap((point) => [point.title, point.body]),
  ].join("\n");
  const claims = findUnexplainedClaims(checkText, approved, input.brandKit?.commonNotices ?? "");
  if (claims.numbers.length + claims.words.length > 0) {
    warnings.push(`근거 없는 주장 표현을 지웠습니다: ${[...claims.numbers, ...claims.words].slice(0, 5).join(", ")}`);
  }

  return {
    ...chain.value,
    provider: chain.provider === "gemini" ? `gemini_${chain.model}` : `openai_${chain.model}`,
    model: chain.model,
    attempts: chain.attempts,
    warnings,
  };
}
