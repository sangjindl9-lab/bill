import { describe, expect, it } from "vitest";
import type { ProductAnalysis } from "@/lib/ai/productAnalysis";
import { buildCutPrompt, type CutInput } from "@/lib/ai/imageGen";
import {
  buildCategoryPlan,
  inferCategoryId,
  resolveCategoryProfile,
} from "@/lib/domain/productCategory";
import { buildBlocksFromCopy } from "@/lib/services/generationService";
import { renderDetailPageHtml } from "@/lib/render/html";
import { getTemplate } from "@/lib/domain/templates";
import type { AnyBlock } from "@/lib/domain/types";
import { makeProject } from "./helpers";

const base: Omit<ProductAnalysis, "productNameKo" | "category" | "productType" | "mainProduct"> = {
  wearable: false,
  colors: ["검정"],
  materials: ["겉보기 고무"],
  details: ["트레드 패턴"],
  styleKeywords: ["사계절"],
  targetCustomer: "승용차 운전자",
  usageScenes: ["차량 장착", "계절 교체"],
  sellingPoints: ["깊은 트레드"],
  cautions: [],
  sizeHint: "",
  subjectType: "other",
  notes: [],
};

const tire: ProductAnalysis = {
  ...base,
  productNameKo: "자동차용 사계절 타이어 교체용 프리미엄 휠",
  category: "자동차용품 > 타이어",
  productType: "타이어",
  mainProduct: "black all-season passenger car tire with directional tread pattern and raised sidewall lettering",
  wearable: false,
  categoryKey: "automotive",
};

const vitamin: ProductAnalysis = {
  ...base,
  productNameKo: "데일리 비타민C 정 100정",
  category: "건강기능식품 > 비타민",
  productType: "비타민제",
  mainProduct: "white plastic supplement bottle with a white cap and a blue label",
  categoryKey: "health",
} as ProductAnalysis;

const laptop: ProductAnalysis = {
  ...base,
  productNameKo: "무선 노트북 거치대",
  category: "전자제품 > IT 액세서리",
  productType: "노트북 거치대",
  mainProduct: "aluminium laptop stand with rubber pads and adjustable hinge",
  categoryKey: "electronics",
};

const product: CutInput["product"] = { buffer: Buffer.from("x"), mime: "image/jpeg", filename: "p.jpg" };

describe("상품 카테고리 추론", () => {
  it("카테고리 글자로 상품 성격을 찾는다", () => {
    expect(inferCategoryId("자동차용 사계절 타이어 교체용 프리미엄 휠")).toBe("automotive");
    expect(inferCategoryId("비타민C 영양제 100정")).toBe("health");
    expect(inferCategoryId("무선 노트북 거치대")).toBe("electronics");
    expect(inferCategoryId("데일리 캔버스 토트백")).toBe("fashion");
    expect(inferCategoryId("주방 텀블러 500ml")).toBe("home");
    expect(inferCategoryId("알 수 없는 물건")).toBeNull();
  });

  it("Vision 이 준 categoryKey 를 우선하고, 없으면 글자로 추론한다", () => {
    expect(resolveCategoryProfile(tire).id).toBe("automotive");
    const legacy = { ...tire, categoryKey: null } as ProductAnalysis;
    expect(resolveCategoryProfile(legacy).id).toBe("automotive");
    const unknown = { ...tire, categoryKey: null, category: "기타", productType: "물건", productNameKo: "물건", mainProduct: "generic item" } as ProductAnalysis;
    expect(resolveCategoryProfile(unknown).id).toBe("other");
  });

  it("카테고리마다 갤러리 배지·제목·사용법 제목이 다르다", () => {
    const auto = buildCategoryPlan(tire);
    expect(auto.galleryKicker).toBe("IN USE");
    expect(auto.galleryTitle).toBe("실제 장착 모습");
    expect(auto.usageTitle).toBe("장착·관리 안내");
    expect(auto.includePerson).toBe(false);

    const health = buildCategoryPlan(vitamin);
    expect(health.galleryKicker).toBe("DAILY");
    expect(health.galleryTitle).toBe("매일 쓰는 모습");
    expect(health.includePerson).toBe(false);

    const digital = buildCategoryPlan(laptop);
    expect(digital.galleryKicker).toBe("IN USE");
    expect(digital.galleryTitle).toBe("실제 사용 환경");
    expect(digital.usageTitle).toBe("설치·사용 방법");

    const fashion = buildCategoryPlan({
      ...tire,
      productNameKo: "캔버스 토트백",
      category: "패션잡화 > 가방",
      productType: "토트백",
      wearable: true,
      categoryKey: "fashion",
    });
    expect(fashion.galleryKicker).toBe("LOOKBOOK");
    expect(fashion.includePerson).toBe(true);
  });

  it("Vision 이 준 영어 장면은 쓰고, 한글·빈 값은 프로필 기본값으로 되돌린다", () => {
    const withScene = buildCategoryPlan({
      ...tire,
      lifestyleScenePrompt: "the tire fitted on a white SUV in a clean garage, three-quarter view of the wheel arch",
      galleryKicker: "on road",
      galleryTitle: "차량 장착 컷",
    });
    expect(withScene.heroScene).toContain("white SUV");
    expect(withScene.galleryKicker).toBe("ON ROAD");
    expect(withScene.galleryTitle).toBe("차량 장착 컷");
    expect(withScene.sceneSource).toBe("ai");

    const koreanScene = buildCategoryPlan({ ...tire, lifestyleScenePrompt: "차량에 장착된 모습을 보여 주세요" });
    expect(koreanScene.heroScene).toContain("service garage");
    expect(koreanScene.sceneSource).toBe("profile");
  });
});

describe("카테고리별 이미지 프롬프트", () => {
  it("타이어는 차량에 장착된 모습으로 만들고 사람이 들고 서는 장면을 금지한다", () => {
    const prompt = buildCutPrompt({ kind: "hero", analysis: tire, product });
    expect(prompt).toContain("fitted on the wheel of a modern sedan");
    expect(prompt).toContain("Never place the product on a table");
    expect(prompt).toContain("Never show a person standing and holding the product");
    expect(prompt).toContain("No people, no hands");
    expect(prompt).not.toContain("Korean model");
    expect(prompt).not.toContain("wearing or carrying");
  });

  it("전자제품은 실제 설치 공간에서 쓰는 모습으로 만든다", () => {
    const prompt = buildCutPrompt({ kind: "hero", analysis: laptop, product });
    expect(prompt).toContain("tidy modern desk");
    expect(prompt).toContain("No people, no hands");
    expect(prompt).not.toContain("Korean model");
  });

  it("비타민은 밝은 식탁에서 섭취를 준비하는 장면으로 만든다", () => {
    const prompt = buildCutPrompt({ kind: "hero", analysis: vitamin, product });
    expect(prompt).toContain("kitchen table");
    expect(prompt).toContain("glass of water");
    expect(prompt).not.toContain("Korean model");
  });

  it("상황컷도 카테고리 장면을 따르고 첫 컷과 다른 각도를 요구한다", () => {
    const auto = buildCutPrompt({ kind: "usage", analysis: tire, product });
    expect(auto).toContain("parked outdoors");
    expect(auto).toContain("different angle");
    expect(auto).not.toContain("Korean model");
  });

  it("디테일 컷은 카테고리별 대상(트레드·포트·정제)을 클로즈업한다", () => {
    expect(buildCutPrompt({ kind: "detail", analysis: tire, product })).toContain("tread blocks");
    expect(buildCutPrompt({ kind: "detail", analysis: laptop, product })).toContain("ports, buttons");
    expect(buildCutPrompt({ kind: "detail", analysis: vitamin, product })).toContain("tablet or capsule");
  });
});

describe("카테고리별 섹션 라벨 (블록·렌더)", () => {
  const copy = {
    hero: { badge: "", headline: "사계절 내내 같은 접지력", subheading: "" },
    hook: { eyebrow: "WHY THIS", title: "타이어는 계절이 바뀔 때가 가장 중요합니다", body: "", bullets: [], detailTitle: "", detailBody: "" },
    points: [{ tag: "TREAD", title: "깊은 트레드", body: "빗길에서도 접지력을 유지합니다." }],
    usage: { title: "", steps: ["차량을 평탄한 곳에 세우고", "휠 너트를 풀고", "타이어를 장착합니다"] },
    styling: { title: "", body: "" },
    spec: [],
    components: [],
    cautions: [],
    faq: [],
    shipping: "",
    exchange: "",
    keywords: [],
  };

  it("타이어 상세페이지에는 LOOKBOOK 대신 IN USE · 실제 장착 모습이 들어간다", async () => {
    const { project, photos } = await makeProject({ photos: 1, templateId: "living" });
    const blocks = buildBlocksFromCopy(project, copy, tire, photos, []);
    const gallery = blocks.find((block) => block.type === "gallery") as Extract<AnyBlock, { type: "gallery" }>;
    const usage = blocks.find((block) => block.type === "usage") as Extract<AnyBlock, { type: "usage" }>;

    expect(gallery.data.title).toBe("실제 장착 모습");
    expect(gallery.data.kicker).toBe("IN USE");
    expect(usage.data.title).toBe("장착·관리 안내");

    const html = renderDetailPageHtml({
      productTitle: project.title,
      template: getTemplate("living"),
      channel: { width: 860, maxHeight: null },
      blocks,
      photos,
      facts: [],
      brandKit: null,
      imageSrc: () => "data:image/jpeg;base64,AAAA",
      watermark: false,
    });
    expect(html).toContain("IN USE");
    expect(html).toContain("실제 장착 모습");
    expect(html).not.toContain("LOOKBOOK");
  });

  it("패션 상품은 기존처럼 LOOKBOOK 을 유지한다", async () => {
    const { project, photos } = await makeProject({ photos: 1, templateId: "fashion" });
    const fashion: ProductAnalysis = {
      ...tire,
      productNameKo: "캔버스 토트백",
      category: "패션잡화 > 가방",
      productType: "토트백",
      wearable: true,
      categoryKey: "fashion",
    };
    const blocks = buildBlocksFromCopy(project, copy, fashion, photos, []);
    const gallery = blocks.find((block) => block.type === "gallery") as Extract<AnyBlock, { type: "gallery" }>;
    expect(gallery.data.kicker).toBe("LOOKBOOK");
    expect(renderDetailPageHtml({
      productTitle: project.title,
      template: getTemplate("fashion"),
      channel: { width: 860, maxHeight: null },
      blocks,
      photos,
      facts: [],
      brandKit: null,
      imageSrc: () => "data:image/jpeg;base64,AAAA",
      watermark: false,
    })).toContain("LOOKBOOK");
  });
});
