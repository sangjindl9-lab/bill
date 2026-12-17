import { describe, expect, it } from "vitest";
import {
  DETAIL_BLOCK_ORDER,
  JOURNEY_STEPS,
  journeyCoverage,
  journeyPromptBlock,
  journeyStepFor,
  journeySummary,
} from "@/lib/domain/persuasion";
import { BLOCK_TYPES, type AnyBlock } from "@/lib/domain/types";
import { buildBlocksFromCopy } from "@/lib/services/generationService";
import { renderDetailPageHtml } from "@/lib/render/html";
import { getTemplate } from "@/lib/domain/templates";
import { resolvePersuasion } from "@/lib/ai/persuasionCopy";
import type { SalesCopy } from "@/lib/ai/salesCopy";
import type { ProductAnalysis } from "@/lib/ai/productAnalysis";
import { makeProject } from "./helpers";

/**
 * 13섹션 설득 구조 — 참고 오픈소스(codex-sangpye-skill)의 감정 여정을
 * 우리 블록 체계로 옮겼을 때 구조가 유지되는지 확인한다.
 */

const analysis: ProductAnalysis = {
  productNameKo: "캔버스 토트백",
  category: "패션잡화 > 가방",
  productType: "토트백",
  wearable: true,
  mainProduct: "a beige canvas tote bag with leather handles",
  colors: ["베이지"],
  materials: ["겉보기 캔버스"],
  details: ["가죽 손잡이", "안쪽 포켓"],
  styleKeywords: ["데일리"],
  targetCustomer: "출퇴근하는 20~30대",
  usageScenes: ["출근길", "주말 나들이"],
  sellingPoints: ["노트북이 들어가는 넉넉한 폭", "단단한 형태"],
  cautions: ["물세탁을 피해야 합니다"],
  sizeHint: "가로로 넉넉한 편",
  subjectType: "fashion",
  categoryKey: "fashion",
  notes: [],
};

const copy: SalesCopy = {
  hero: { badge: "DAILY", headline: "매일 드는 가방은 가벼워야 하니까", subheading: "출근길 소지품이 한 번에 정리됩니다." },
  hook: {
    eyebrow: "WHY THIS",
    title: "가방을 바꾸면 아침이 조금 가벼워집니다",
    body: "매일 드는 가방은 예쁜 것보다 오래 편한 것이 중요합니다.",
    bullets: ["노트북과 물병이 한 번에 안 들어감", "어깨가 아픈 좁은 손잡이", "매일 뒤지는 안쪽 수납"],
    detailTitle: "하나로 충분한 수납",
    detailBody: "단단한 캔버스 원단에 가죽 손잡이를 더했습니다. 안쪽 포켓에 작은 소지품을 정리할 수 있습니다.",
  },
  points: [
    { tag: "MATERIAL", title: "단단한 캔버스", body: "형태가 쉽게 무너지지 않습니다." },
    { tag: "DETAIL", title: "가죽 손잡이", body: "어깨에 닿는 부분을 부드럽게 마감했습니다." },
    { tag: "DAILY", title: "넉넉한 수납", body: "노트북과 물병을 함께 넣어도 여유가 있습니다." },
  ],
  usage: { title: "이렇게 들어요", steps: ["노트북을 먼저 넣고", "포켓에 소지품을 정리합니다"] },
  styling: { title: "이런 날에", body: "출근과 주말 모두 어울립니다." },
  spec: [],
  components: [],
  cautions: [],
  faq: [{ q: "세탁은 어떻게 하나요?", a: "물세탁은 피하고 마른 천으로 닦아 주세요." }],
  shipping: "평일 오후 출고됩니다.",
  exchange: "수령 후 문제가 있으면 문의해 주세요.",
  keywords: ["토트백"],
};

describe("13섹션 설득 구조", () => {
  it("13단계가 Hero→CTA 순서로 정의되어 있고 각 단계에 블록 종류가 있다", () => {
    expect(JOURNEY_STEPS).toHaveLength(13);
    expect(JOURNEY_STEPS.map((step) => step.id)).toEqual([
      "hero",
      "pain",
      "problem",
      "story",
      "solution",
      "how",
      "proof",
      "authority",
      "benefits",
      "risk",
      "compare",
      "filter",
      "cta",
    ]);
    for (const step of JOURNEY_STEPS) {
      expect(BLOCK_TYPES).toContain(step.blockType);
      expect(step.guide.length).toBeGreaterThan(10);
    }
    expect(journeyStepFor("problem")?.step).toBe(3);
    expect(journeyStepFor("spec")).toBeNull();
    expect(journeyPromptBlock()).toContain("13) CTA");
  });

  it("블록 순서가 13섹션을 모두 포함하고 보조 섹션은 사이에 들어간다", () => {
    const steps = DETAIL_BLOCK_ORDER.map((type) => journeyStepFor(type)?.step).filter((step): step is number => Boolean(step));
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(DETAIL_BLOCK_ORDER[DETAIL_BLOCK_ORDER.length - 1]).toBe("cta");
    // 보조 섹션
    expect(DETAIL_BLOCK_ORDER).toContain("spec");
    expect(DETAIL_BLOCK_ORDER).toContain("faq");
  });

  it("카피가 비어 있어도 13섹션이 모두 문장으로 채워진다 (없는 수치·후기는 만들지 않는다)", () => {
    const persuasion = resolvePersuasion(copy, analysis);
    expect(persuasion.problem.causes.length).toBeGreaterThan(0);
    expect(persuasion.story.beforeBody.length).toBeGreaterThan(0);
    expect(persuasion.story.afterBody.length).toBeGreaterThan(0);
    expect(persuasion.proof.highlights.length).toBeGreaterThan(0);
    expect(persuasion.authority.points.length).toBeGreaterThan(0);
    expect(persuasion.compare.rows.length).toBeGreaterThan(0);
    expect(persuasion.filter.recommend.length).toBeGreaterThan(0);
    expect(persuasion.risk.items.length).toBeGreaterThan(0);
    expect(persuasion.cta.title.length).toBeGreaterThan(0);
    // 실제 후기는 AI 가 쓰지 않는다 — 블록을 만들 때도 빈 칸으로 둔다.
    expect(persuasion).not.toHaveProperty("quote");
  });
});

describe("13섹션 블록 생성·렌더", () => {
  it("카피·사진으로 13섹션 + 보조 섹션 블록을 만들고 모두 보인다", async () => {
    const { project, photos } = await makeProject({ photos: 2, templateId: "fashion" });
    const blocks = buildBlocksFromCopy(project, copy, analysis, photos, []);
    expect(blocks).toHaveLength(DETAIL_BLOCK_ORDER.length);
    expect(blocks.map((block) => block.type)).toEqual(DETAIL_BLOCK_ORDER);
    expect(blocks.every((block) => block.visible)).toBe(true);

    const summary = journeySummary(blocks);
    expect(summary.covered).toBe(13);
    expect(summary.missing).toEqual([]);

    const proof = blocks.find((block) => block.type === "proof") as Extract<AnyBlock, { type: "proof" }>;
    expect(proof.data.quotes).toEqual([]);
    expect(proof.data.highlights.length).toBeGreaterThan(0);

    // 사진은 히어로·솔루션·혜택에만 쓰고 같은 사진을 두 번 쓰지 않는다.
    const gallery = blocks.find((block) => block.type === "gallery") as Extract<AnyBlock, { type: "gallery" }>;
    const hero = blocks.find((block) => block.type === "hero") as Extract<AnyBlock, { type: "hero" }>;
    const points = blocks.find((block) => block.type === "points") as Extract<AnyBlock, { type: "points" }>;
    const used = [
      hero.data.imagePhotoId,
      ...gallery.data.items.map((item) => item.photoId),
      ...points.data.items.map((item) => item.photoId),
    ].filter((id): id is string => Boolean(id));
    expect(new Set(used).size).toBe(used.length);
  });

  it("새 섹션이 860px 레이아웃으로 렌더링된다", async () => {
    const { project, photos } = await makeProject({ photos: 2, templateId: "fashion" });
    const blocks = buildBlocksFromCopy(project, copy, analysis, photos, []);
    const html = renderDetailPageHtml({
      productTitle: project.title,
      template: getTemplate("fashion"),
      channel: { width: 860, maxHeight: null },
      blocks,
      photos,
      facts: [],
      brandKit: null,
      imageSrc: () => "data:image/jpeg;base64,AAAA",
      watermark: false,
    });
    for (const className of [
      "ndp-problem",
      "cause-card",
      "ndp-story",
      "story-panel before",
      "story-panel after",
      "ndp-proof",
      "proof-card",
      "ndp-authority",
      "authority-card",
      "ndp-risk",
      "risk-card",
      "ndp-compare",
      "compare-table",
      "ndp-filter",
      "filter-col yes",
      "ndp-cta",
      "cta-button",
    ]) {
      expect(html).toContain(className);
    }
    expect(html).toContain("문제 정의");
    expect(html).toContain("이런 분께 맞아요");
    // 편집용 스크립트·푸터는 여전히 들어가지 않는다.
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("ndp-footer");
  });

  it("섹션을 숨기면 채움 현황에서 빠진다", async () => {
    const { project, photos } = await makeProject({ photos: 1 });
    const blocks = buildBlocksFromCopy(project, copy, analysis, photos, []);
    const withoutCompare = blocks.map((block) => (block.type === "compare" ? { ...block, visible: false } : block));
    const coverage = journeyCoverage(withoutCompare);
    expect(coverage.find((item) => item.id === "compare")?.present).toBe(false);
    expect(journeySummary(withoutCompare).missing).toContain("11. 비교");
  });
});
