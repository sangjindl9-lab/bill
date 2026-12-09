import { describe, expect, it, vi, afterEach } from "vitest";
import { sanitizeCopyText, sanitizeCopy, type SalesCopy } from "@/lib/ai/salesCopy";
import { buildCutPrompt, type CutInput } from "@/lib/ai/imageGen";
import type { ProductAnalysis } from "@/lib/ai/productAnalysis";
import { withProviderChain, providerOrder } from "@/lib/ai/providers";
import { buildBlocksFromCopy } from "@/lib/services/generationService";
import { renderDetailPageHtml } from "@/lib/render/html";
import { getTemplate } from "@/lib/domain/templates";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import type { AnyBlock, Fact, Photo } from "@/lib/domain/types";
import { makeProject } from "./helpers";

const analysis: ProductAnalysis = {
  productNameKo: "데일리 캔버스 토트백",
  category: "패션잡화 > 가방",
  productType: "토트백",
  wearable: true,
  mainProduct: "light blue canvas tote bag with pale blue leather handles and trim",
  colors: ["라이트 블루", "베이지"],
  materials: ["겉보기 캔버스"],
  details: ["가죽 손잡이", "안감 포켓"],
  styleKeywords: ["데일리", "미니멀"],
  targetCustomer: "출퇴근하는 20~30대 직장인",
  usageScenes: ["출근길", "주말 카페", "여행"],
  sellingPoints: ["노트북이 들어가는 넉넉한 수납"],
  cautions: ["물세탁은 피해 주세요"],
  sizeHint: "A4 노트북이 들어가는 크기",
  subjectType: "fashion",
  notes: [],
};

const copy: SalesCopy = {
  hero: { badge: "DAILY BAG", headline: "가볍게 들고 나가는 하루", subheading: "출근부터 주말까지 함께하는 데일리 토트백" },
  hook: {
    eyebrow: "WHY THIS",
    title: "가방을 바꾸면 하루가 가벼워집니다",
    body: "매일 들고 다니는 가방은 무게보다 쓰임이 중요합니다.",
    bullets: ["노트북과 물병을 함께", "어깨가 편한 넓은 손잡이"],
    detailTitle: "상세 설명",
    detailBody: "단단한 캔버스 원단에 가죽 손잡이를 더했습니다. 안감 포켓에 작은 소지품을 정리할 수 있습니다.",
  },
  points: [
    { tag: "MATERIAL", title: "단단한 캔버스", body: "형태가 쉽게 무너지지 않습니다." },
    { tag: "DETAIL", title: "가죽 손잡이", body: "어깨에 닿는 부분을 부드럽게 마감했습니다." },
    { tag: "DAILY", title: "넉넉한 수납", body: "노트북과 물병을 함께 넣을 수 있습니다." },
  ],
  usage: { title: "이렇게 들어요", steps: ["노트북을 먼저 넣고", "지퍼 포켓에 소지품을 정리합니다"] },
  styling: { title: "스타일링", body: "셔츠와 슬랙스에 자연스럽게 어울립니다." },
  spec: [{ label: "소재", value: "캔버스" }],
  components: ["본체"],
  cautions: ["물세탁은 피해 주세요"],
  faq: [{ q: "노트북이 들어가나요?", a: "A4 크기 노트북이 들어갑니다." }],
  shipping: "결제 후 순차 발송됩니다.",
  exchange: "수령 후 문제가 있으면 문의해 주세요.",
  keywords: ["토트백", "캔버스가방"],
};

describe("AI 카피 정리", () => {
  it("근거 없는 수치·최상급 표현을 지운다", () => {
    const text = "최고급 소재로 500ml 물병이 들어가고 100% 만족합니다.";
    const cleaned = sanitizeCopyText(text, "");
    expect(cleaned).not.toContain("500ml");
    expect(cleaned).not.toContain("최고급");
    expect(cleaned).not.toContain("100%");
    expect(cleaned).toContain("물병");
  });

  it("승인된 사실에 있는 수치는 남긴다", () => {
    const cleaned = sanitizeCopyText("500ml 물병이 들어갑니다.", "500ml");
    expect(cleaned).toContain("500ml");
  });

  it("자리표시 문구를 남기지 않는다", () => {
    const cleaned = sanitizeCopyText("소재는 확인 필요 합니다.", "");
    expect(cleaned).not.toContain("확인 필요");
  });

  it("카피 전체를 글자 수 제한 안으로 정리한다", () => {
    const messy: SalesCopy = {
      ...copy,
      hero: { ...copy.hero, headline: "최고 ".repeat(40) + "100% 만족" },
      points: [...copy.points, ...copy.points, ...copy.points].map((point) => ({ ...point, body: "가".repeat(500) })),
    };
    const cleaned = sanitizeCopy(messy, [], null);
    expect(cleaned.hero.headline.length).toBeLessThanOrEqual(100);
    expect(cleaned.points.length).toBeLessThanOrEqual(4);
    expect(cleaned.points[0].body.length).toBeLessThanOrEqual(400);
  });
});

describe("AI 이미지 프롬프트", () => {
  const base: Omit<CutInput, "kind"> = {
    analysis,
    product: { buffer: Buffer.from("x"), mime: "image/jpeg", filename: "p.jpg" },
  };

  it("모든 컷에 '원본 제품 유지' 지시가 들어간다", () => {
    for (const kind of ["hero", "usage", "detail", "extra"] as const) {
      const prompt = buildCutPrompt({ ...base, kind });
      expect(prompt).toContain("exact product shown in the input photo");
      expect(prompt.toLowerCase()).toContain("do not redesign");
      expect(prompt).toContain("must not look like a copy of the input photo");
    }
  });

  it("착용형 상품은 모델 착용/소지 장면으로 만든다", () => {
    const prompt = buildCutPrompt({ ...base, kind: "hero" });
    expect(prompt).toContain("Korean model");
    expect(prompt).toContain("wearing or carrying");
  });

  it("생활용품은 사람 없이 실제 사용 공간에 놓인 장면으로 바꾼다", () => {
    const prompt = buildCutPrompt({
      ...base,
      kind: "hero",
      analysis: {
        ...analysis,
        wearable: false,
        category: "생활용품 > 텀블러",
        productType: "텀블러",
        productNameKo: "스테인리스 텀블러",
        mainProduct: "matte stainless steel tumbler with a black lid",
        categoryKey: "home",
        usageScenes: ["사무실 책상"],
      },
    });
    expect(prompt).toContain("in the room of a real Korean home");
    expect(prompt).toContain("No people, no hands");
    expect(prompt).not.toContain("wearing or carrying");
    expect(prompt).not.toContain("Korean model");
  });

  it("디테일 컷은 모델·텍스트 없이 근접 촬영을 지시한다", () => {
    const prompt = buildCutPrompt({ ...base, kind: "detail" });
    expect(prompt).toContain("macro close-up");
    expect(prompt).toContain("no model");
    expect(prompt).toContain("no text");
  });

  it("네 컷의 프롬프트가 서로 다르고 카메라 지시가 겹치지 않는다", () => {
    const prompts = (["hero", "usage", "detail", "extra"] as const).map((kind) => buildCutPrompt({ ...base, kind }));
    expect(new Set(prompts).size).toBe(4);
    expect(prompts[0]).toContain("eye level");
    expect(prompts[1]).toContain("different position and distance");
    expect(prompts[2]).toContain("extreme close-up");
    expect(prompts[3]).toContain("top-down");
  });

  it("추가 연출컷은 카테고리에 맞는 네 번째 장면(패키지·구성)을 쓴다", () => {
    const prompt = buildCutPrompt({
      ...base,
      kind: "extra",
      analysis: { ...analysis, categoryKey: "electronics", category: "전자제품", productType: "무선 충전기" },
    });
    expect(prompt).toContain("retail box");
    expect(prompt).toContain("what-is-in-the-box");
  });
});

describe("제공자 폴백 체인", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("Gemini 키가 없으면 OpenAI 부터 시도한다", () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    expect(providerOrder()[0]).toBe("gemini");
    expect(providerOrder()[1]).toBe("openai");
  });

  it("첫 제공자가 실패하면 다음 제공자로 넘어가고 실패 사유를 남긴다", async () => {
    vi.stubEnv("GEMINI_API_KEY", "AQ.test-key-value-123456");
    vi.stubEnv("OPENAI_API_KEY", "sk-test-openai-key-1234567890");
    vi.resetModules();
    const providers = await import("@/lib/ai/providers");
    const result = await providers.withProviderChain(async (provider) => {
      if (provider === "gemini") throw new Error("HTTP 429: quota exceeded");
      return { value: "ok", model: "gpt-4o-mini" };
    });
    expect(result.value).toBe("ok");
    expect(result.provider).toBe("openai");
    expect(result.attempts[0].ok).toBe(false);
    expect(result.attempts[0].error).toContain("429");
    expect(JSON.stringify(result.attempts)).not.toContain("sk-test-openai-key");
  });

  it("두 제공자 모두 실패하면 어떤 단계에서 실패했는지 알려 준다", async () => {
    vi.stubEnv("GEMINI_API_KEY", "AQ.test-key-value-123456");
    vi.stubEnv("OPENAI_API_KEY", "sk-test-openai-key-1234567890");
    vi.resetModules();
    const providers = await import("@/lib/ai/providers");
    await expect(
      providers.withProviderChain(async () => {
        throw new Error("HTTP 500: down");
      }),
    ).rejects.toThrow(/gemini: HTTP 500.*openai: HTTP 500/);
  });
});

describe("AI 블록 구성", () => {
  it("카피·사진·컷으로 블록을 만들고 가격·스펙·FAQ를 채운다", async () => {
    const { project, photos, repos } = await makeProject({ photos: 1, templateId: "fashion" });
    const aiPhoto: Photo = {
      id: "ai-hero-cut",
      projectId: project.id,
      originalName: "메인 착용 연출컷.jpg",
      mime: "image/jpeg",
      width: 1200,
      height: 1800,
      bytes: 1000,
      role: "hero",
      roleSource: "ai",
      warnings: [],
      orderIndex: 9,
      createdAt: new Date().toISOString(),
      provider: "openai_gpt-image-2",
      aiCutKind: "hero",
    };
    const now = new Date().toISOString();
    const priceFact: Fact = {
      id: "fact-price",
      projectId: project.id,
      kind: "price",
      label: "판매가",
      value: "39000",
      unit: null,
      source: "seller_input",
      evidence: null,
      status: "approved",
      previousValue: null,
      conflictValue: null,
      updatedAt: now,
      createdAt: now,
    };

    const blocks = buildBlocksFromCopy(project, copy, analysis, [...photos, aiPhoto], [priceFact]);
    const byType = (type: string) => blocks.find((block) => block.type === type) as AnyBlock;

    const hero = byType("hero") as Extract<AnyBlock, { type: "hero" }>;
    expect(hero.data.heading).toBe(copy.hero.headline);
    expect(hero.data.imagePhotoId).toBe("ai-hero-cut");

    const hook = byType("hook") as Extract<AnyBlock, { type: "hook" }>;
    expect(hook.data.detailBody).toContain("캔버스");

    const points = byType("points") as Extract<AnyBlock, { type: "points" }>;
    expect(points.data.items.length).toBe(3);

    // 히어로에 쓴 사진은 다른 블록에서 다시 쓰지 않는다.
    const gallery = byType("gallery") as Extract<AnyBlock, { type: "gallery" }>;
    expect(gallery.data.items.map((item) => item.photoId)).not.toContain("ai-hero-cut");
    const usedIds = [hero.data.imagePhotoId, ...points.data.items.map((item) => item.photoId)].filter(Boolean);
    expect(new Set(usedIds).size).toBe(usedIds.length);

    const spec = byType("spec") as Extract<AnyBlock, { type: "spec" }>;
    expect(spec.data.rows.some((row) => row.label === "판매가" && row.value.includes("39,000"))).toBe(true);

    const faq = byType("faq") as Extract<AnyBlock, { type: "faq" }>;
    expect(faq.data.items.length).toBe(1);
    expect(repos.projects.get(project.id)).not.toBeNull();
  });

  it("만들어진 페이지가 860px 세로형 리테일 레이아웃으로 렌더링된다", async () => {
    const { project, photos } = await makeProject({ photos: 1, templateId: "fashion" });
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
    expect(html).toContain("ndp-page");
    expect(html).toContain("width: 860px");
    expect(html).toContain("ndp-hook");
    expect(html).toContain("ndp-gallery");
    expect(html).toContain("hook-detail");
    expect(html).not.toContain("ndp-footer");
    expect(html).not.toContain("누구나 상세 페이지로 제작");
    expect(html).not.toContain("ndp-point\"");
  });
});


describe("분석 응답 관용 처리", () => {
  it("enum 밖의 subjectType(예: beauty)은 other 로 낮추고, 모르는 categoryKey 는 비운다", async () => {
    const { coerceAnalysisPayload } = await import("@/lib/ai/productAnalysis");
    const coerced = coerceAnalysisPayload({ subjectType: "beauty", categoryKey: "cosmetic", productNameKo: "세럼" }) as Record<string, unknown>;
    expect(coerced.subjectType).toBe("other");
    expect(coerced.categoryKey).toBeNull();
    expect(coerced.productNameKo).toBe("세럼");

    const valid = coerceAnalysisPayload({ subjectType: "fashion", categoryKey: "beauty" }) as Record<string, unknown>;
    expect(valid.subjectType).toBe("fashion");
    expect(valid.categoryKey).toBe("beauty");
  });
});
