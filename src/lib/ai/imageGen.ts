import sharp from "sharp";
import { config } from "@/lib/config";
import { redactSecrets } from "@/lib/security/redact";
import { buildCategoryPlan, cutLabel, type CategoryPlan } from "@/lib/domain/productCategory";
import type { ProductAnalysis } from "./productAnalysis";
import {
  geminiImageEdit,
  openaiImageEdit,
  providerOrder,
  providerReady,
  type ProviderAttempt,
  type ProviderId,
} from "./providers";

/**
 * 업로드한 실제 상품 사진을 입력으로 OpenAI/Gemini 이미지 편집을 호출해
 * 같은 제품이 유지된 착용·사용컷, 상황 연출컷, 디테일 컷을 만든다.
 * 1순위 Gemini → 실패 시 OpenAI 자동 폴백.
 *
 * 장면은 상품 성격(productCategory)에 따라 달라진다.
 *  - 타이어·자동차 부품: 차량에 장착된 모습 (사람이 실내에서 들고 서는 장면 금지)
 *  - 전자제품: 실제 설치 공간에서 작동하는 모습
 *  - 비타민·건강식품: 밝은 식탁·주방에서 섭취 준비 장면
 *  - 패션: 모델이 착용·소지한 모습
 */

export type CutKind = "hero" | "usage" | "detail";

/** 카테고리를 모를 때 쓰는 기본 라벨 (plan 이 있으면 cutLabel 사용) */
export const CUT_LABEL: Record<CutKind, string> = {
  hero: "메인 사용 연출컷",
  usage: "상황별 활용컷",
  detail: "디테일 클로즈업컷",
};

export interface CutInput {
  kind: CutKind;
  analysis: ProductAnalysis;
  product: { buffer: Buffer; mime: string; filename: string };
  /** 같은 프로젝트에서 이미 만든 컷 설명 (장면이 겹치지 않게) */
  avoidScenes?: string[];
  /** 카테고리 계획 (없으면 분석 결과로 만든다) */
  plan?: CategoryPlan;
  signal?: AbortSignal;
}

export interface CutResult {
  buffer: Buffer;
  mime: string;
  width: number;
  height: number;
  provider: string;
  model: string;
  prompt: string;
  label: string;
  attempts: ProviderAttempt[];
  notes: string[];
}

function planOf(input: CutInput): CategoryPlan {
  return input.plan ?? buildCategoryPlan(input.analysis);
}

export function buildCutPrompt(input: CutInput): string {
  const { analysis, kind } = input;
  const plan = planOf(input);
  const product = analysis.mainProduct;

  const preserve = [
    `Use the exact product shown in the input photo: ${product}.`,
    "Reproduce it faithfully — same silhouette, proportions, color, material texture, hardware, stitching and label placement.",
    "Do not redesign it, do not change its color, do not add or remove parts, do not invent a brand logo.",
    "Do not include any text, watermark, price tag, or extra copies of the product.",
  ].join(" ");

  const framing = [
    `The product is a ${analysis.productType || plan.categoryLabel} — show it the way it is really used in everyday life, not held up for a display shot.`,
    `Scene rules: ${plan.forbidden}`,
  ].join(" ");

  if (kind === "hero") {
    if (plan.includePerson) {
      if (analysis.wearable) {
        const person = plan.person || "a Korean model in her late twenties with natural makeup and realistic skin texture";
        return [
          preserve,
          `Create a premium editorial lifestyle photograph: ${person}, naturally wearing or carrying this exact product while ${plan.heroScene}, waist-up composition, soft natural daylight, shallow depth of field, candid relaxed pose, warm neutral color grading.`,
          "Ultra realistic commercial photography for a Korean online store detail page, vertical 3:4 framing, sharp focus on the product.",
          framing,
        ].join(" ");
      }
      const person = plan.person || "a single hand and forearm of a Korean adult, only the hand in frame";
      return [
        preserve,
        `Create a premium lifestyle photograph: ${person} using this exact product by hand — ${plan.heroScene}, natural indoor daylight, clean modern Korean interior, waist-up composition, shallow depth of field.`,
        "Ultra realistic commercial photography, vertical 3:4 framing, sharp focus on the product in use.",
        framing,
      ].join(" ");
    }
    return [
      preserve,
      `Create a premium commercial lifestyle photograph of this exact product in the place where it is really used: ${plan.heroScene}.`,
      "The product is the clear hero of the frame, realistic scale and perspective, soft natural light, shallow depth of field, vertical 3:4 framing.",
      "No people, no hands.",
      framing,
    ].join(" ");
  }

  if (kind === "usage") {
    const personLine = plan.includePerson
      ? `with ${plan.person || "a Korean model"} using it naturally`
      : "with no people and no hands";
    return [
      preserve,
      `Create a second, different lifestyle photograph in another realistic setting: the same product in use, ${personLine}, while ${plan.usageScene}, mid-shot, different angle and setting from the first photo, natural light, realistic proportions.`,
      "Premium commercial lifestyle photography, vertical 3:4 framing, product clearly visible and in focus.",
      framing,
    ].join(" ");
  }

  return [
    preserve,
    `Create an extreme macro close-up product photograph of this exact product: ${plan.detailScene}.`,
    "Camera very close, 45-degree angle, seamless warm off-white studio background, soft shadow, crisp detail on material texture and craftsmanship.",
    "Square 1:1 framing, high-end e-commerce detail cut, no model, no hands, no text.",
  ].join(" ");
}

async function normalize(buffer: Buffer): Promise<{ buffer: Buffer; width: number; height: number; mime: string }> {
  const image = sharp(buffer, { failOn: "error" }).rotate();
  const meta = await image.metadata();
  const width = Math.min(config.generatedImageWidth, meta.width ?? config.generatedImageWidth);
  const out = await sharp(buffer, { failOn: "error" })
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { buffer: out.data, width: out.info.width, height: out.info.height, mime: "image/jpeg" };
}

function sizeFor(kind: CutKind): string {
  return kind === "detail" ? "1024x1024" : "1024x1536";
}

export async function generateCut(input: CutInput): Promise<CutResult> {
  if (config.lifestyleProvider === "local" || config.lifestyleProvider === "external") {
    throw new Error("AI 착용컷 생성이 꺼져 있습니다(NDP_IMAGE_PROVIDER=local).");
  }
  const plan = planOf(input);
  const label = cutLabel(input.kind, plan);
  const prompt = buildCutPrompt({ ...input, plan });
  if (config.aiMock) {
    const { mockCutImage } = await import("./mock");
    const image = await mockCutImage(input.kind);
    const normalized = await normalize(image.buffer);
    return {
      ...normalized,
      provider: "mock",
      model: "mock",
      prompt,
      label,
      attempts: [{ provider: "gemini", model: "mock", ok: true, ms: 1 }],
      notes: ["테스트용 고정 이미지(NDP_AI_MOCK=1)입니다."],
    };
  }
  const attempts: ProviderAttempt[] = [];
  const order = providerOrder().filter(providerReady);
  if (order.length === 0) throw new Error("이미지 생성 키가 설정되지 않았습니다( Gemini·OpenAI 모두 없음 ).");

  for (const provider of order) {
    const model = provider === "gemini" ? config.geminiImageModel : config.openaiImageModel;
    const startedAt = Date.now();
    try {
      const generated =
        provider === "gemini"
          ? await geminiImageEdit({ model, prompt, image: input.product, signal: input.signal })
          : await openaiImageEdit({
              model,
              prompt,
              image: input.product,
              size: sizeFor(input.kind),
              quality: config.imageQuality,
              signal: input.signal,
            });
      const normalized = await normalize(generated.buffer);
      attempts.push({ provider, model, ok: true, ms: Date.now() - startedAt });
      return {
        ...normalized,
        provider: provider === "gemini" ? `gemini_${model}` : `openai_${model}`,
        model,
        prompt,
        label,
        attempts,
        notes: [],
      };
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error));
      attempts.push({ provider, model, ok: false, ms: Date.now() - startedAt, error: message });
    }
  }

  const summary = attempts.map((attempt) => `${attempt.provider}(${attempt.model}) ${attempt.error ?? "실패"}`).join(" / ");
  throw new Error(`이미지를 만들지 못했습니다. ${summary}`);
}

export function attemptSummary(attempts: ProviderAttempt[]): string[] {
  return attempts.map((attempt) => {
    if (attempt.ok) return `${attempt.provider} ${attempt.model} 성공 (${Math.round(attempt.ms / 100) / 10}초)`;
    return `${attempt.provider} ${attempt.model} 실패 — ${attempt.error ?? "알 수 없는 오류"}`;
  });
}

export function activeProviderIds(): ProviderId[] {
  return providerOrder().filter(providerReady);
}
