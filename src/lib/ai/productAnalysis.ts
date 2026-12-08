import { z } from "zod";
import { config } from "@/lib/config";
import {
  openaiChat,
  geminiText,
  withProviderChain,
  type ChainResult,
  type GeminiPart,
  type OpenAIPart,
} from "./providers";

/**
 * 업로드한 상품 사진을 Vision 으로 읽어 상품을 이해한다.
 * - 사진에서 보이는 것만 적는다(재질·인증·수치를 단정하지 않는다 — 추정은 notes 에 남긴다).
 * - 결과는 카피 생성과 이미지 프롬프트의 공통 입력이 된다.
 */

export interface ProductAnalysis {
  productNameKo: string;
  category: string;
  productType: string;
  /** 사람이 착용·소지하는 상품인가 (가방·의류·액세서리 등) */
  wearable: boolean;
  /** 이미지 생성 프롬프트에 넣을 영어 제품 묘사 (색·형태·재질·디테일) */
  mainProduct: string;
  colors: string[];
  materials: string[];
  details: string[];
  styleKeywords: string[];
  targetCustomer: string;
  usageScenes: string[];
  sellingPoints: string[];
  cautions: string[];
  sizeHint: string;
  subjectType: "fashion" | "living" | "digital" | "other";
  notes: string[];
}

const analysisSchema = z.object({
  productNameKo: z.string().min(1).max(80),
  category: z.string().min(1).max(60),
  productType: z.string().min(1).max(40),
  wearable: z.boolean(),
  mainProduct: z.string().min(10).max(600),
  colors: z.array(z.string().max(30)).max(6).default([]),
  materials: z.array(z.string().max(40)).max(6).default([]),
  details: z.array(z.string().max(120)).max(8).default([]),
  styleKeywords: z.array(z.string().max(30)).max(8).default([]),
  targetCustomer: z.string().max(200).default(""),
  usageScenes: z.array(z.string().max(80)).max(6).default([]),
  sellingPoints: z.array(z.string().max(120)).max(6).default([]),
  cautions: z.array(z.string().max(120)).max(6).default([]),
  sizeHint: z.string().max(120).default(""),
  subjectType: z.enum(["fashion", "living", "digital", "other"]).default("other"),
  notes: z.array(z.string().max(160)).max(6).default([]),
});

export const ANALYSIS_SYSTEM = [
  "너는 한국 이커머스(쿠팡·스마트스토어·무신사) 상품 사진 분석가다.",
  "업로드된 사진을 보고 상품을 정확히 파악해 JSON 하나로만 답한다.",
  "원칙:",
  "1) 사진에서 실제로 보이는 것만 적는다. 보이지 않는 용량·성분·인증·원산지·가격을 만들지 않는다.",
  "2) 재질은 단정하지 말고 '겉보기'로 적는다. 예: '겉보기 캔버스 천'. 확신이 없으면 materials 를 비운다.",
  "3) mainProduct 는 이미지 생성 모델이 같은 제품을 재현할 수 있도록 영어로 색·형태·비율·뚜껑/손잡이/스티치·라벨 위치까지 구체적으로 쓴다.",
  "4) wearable 은 사람이 몸에 착용하거나 들고 다니는 상품이면 true (가방·의류·신발·모자·액세서리·시계). 컵·주방·가전은 false.",
  "5) sellingPoints 는 사진에서 확인되는 특징만 한국어 짧은 문장으로 쓴다. 최고/1위/100%/인증 같은 표현은 쓰지 않는다.",
  "6) 여러 제품이 함께 있으면 가장 앞/중앙의 주력 상품 하나를 기준으로 적고 notes 에 그 사실을 남긴다.",
  '반환 JSON: {"productNameKo":"","category":"","productType":"","wearable":true,"mainProduct":"","colors":[],"materials":[],"details":[],"styleKeywords":[],"targetCustomer":"","usageScenes":[],"sellingPoints":[],"cautions":[],"sizeHint":"","subjectType":"fashion|living|digital|other","notes":[]}',
].join("\n");

export const ANALYSIS_USER = [
  "이 상품 사진을 분석해 JSON 으로 답해 주세요.",
  "productNameKo 는 쇼핑몰 검색에 쓸 한국어 상품명 후보(20~40자, 핵심 키워드 포함)로 씁니다.",
  "usageScenes 는 실제 구매자가 이 상품을 쓰는 장면 3~4개를 한국어로 적습니다.",
].join("\n");

function parseJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("분석 응답에서 JSON 을 찾지 못했습니다.");
  return JSON.parse(candidate.slice(start, end + 1));
}

function normalize(input: z.infer<typeof analysisSchema>): ProductAnalysis {
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  return {
    productNameKo: clean(input.productNameKo),
    category: clean(input.category),
    productType: clean(input.productType),
    wearable: input.wearable,
    mainProduct: clean(input.mainProduct),
    colors: input.colors.map(clean).filter(Boolean).slice(0, 6),
    materials: input.materials.map(clean).filter(Boolean).slice(0, 6),
    details: input.details.map(clean).filter(Boolean).slice(0, 8),
    styleKeywords: input.styleKeywords.map(clean).filter(Boolean).slice(0, 8),
    targetCustomer: clean(input.targetCustomer),
    usageScenes: input.usageScenes.map(clean).filter(Boolean).slice(0, 6),
    sellingPoints: input.sellingPoints.map(clean).filter(Boolean).slice(0, 6),
    cautions: input.cautions.map(clean).filter(Boolean).slice(0, 6),
    sizeHint: clean(input.sizeHint),
    subjectType: input.subjectType,
    notes: input.notes.map(clean).filter(Boolean).slice(0, 6),
  };
}

export interface AnalysisResult {
  analysis: ProductAnalysis;
  provider: string;
  model: string;
  attempts: ChainResult<ProductAnalysis>["attempts"];
}

export async function analyzeProductImages(
  images: { buffer: Buffer; mime: string }[],
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  if (images.length === 0) throw new Error("분석할 상품 사진이 없습니다.");
  const picked = images.slice(0, 2);

  if (config.aiMock) {
    const { MOCK_ANALYSIS } = await import("./mock");
    return { analysis: MOCK_ANALYSIS, provider: "mock", model: "mock", attempts: [{ provider: "gemini", model: "mock", ok: true, ms: 1 }] };
  }

  const chain = await withProviderChain<ProductAnalysis>(async (provider) => {
    if (provider === "gemini") {
      const parts: GeminiPart[] = [{ text: ANALYSIS_USER }];
      for (const image of picked) {
        parts.push({ inlineData: { mimeType: image.mime, data: image.buffer.toString("base64") } });
      }
      const text = await geminiText({
        model: config.geminiTextModel,
        system: ANALYSIS_SYSTEM,
        parts,
        temperature: 0.2,
        json: true,
        signal,
        timeoutMs: 60_000,
      });
      const parsed = analysisSchema.parse(parseJson(text));
      return { value: normalize(parsed), model: config.geminiTextModel };
    }
    const parts: OpenAIPart[] = [{ type: "text", text: ANALYSIS_USER }];
    for (const image of picked) {
      parts.push({
        type: "image_url",
        image_url: { url: `data:${image.mime};base64,${image.buffer.toString("base64")}`, detail: "high" },
      });
    }
    const text = await openaiChat({
      model: config.openaiTextModel,
      system: ANALYSIS_SYSTEM,
      parts,
      temperature: 0.2,
      json: true,
      signal,
      timeoutMs: 60_000,
    });
    const parsed = analysisSchema.parse(parseJson(text));
    return { value: normalize(parsed), model: config.openaiTextModel };
  });

  return {
    analysis: chain.value,
    provider: chain.provider === "gemini" ? `gemini_${chain.model}` : `openai_${chain.model}`,
    model: chain.model,
    attempts: chain.attempts,
  };
}

export function keywordList(analysis: ProductAnalysis): string[] {
  return [...new Set([analysis.productType, ...analysis.styleKeywords, ...analysis.colors].filter(Boolean))].slice(0, 12);
}
