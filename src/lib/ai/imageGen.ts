import sharp from "sharp";
import { config } from "@/lib/config";
import { redactSecrets } from "@/lib/security/redact";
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
 */

export type CutKind = "hero" | "usage" | "detail";

export const CUT_LABEL: Record<CutKind, string> = {
  hero: "메인 착용·사용 연출컷",
  usage: "상황별 활용컷",
  detail: "디테일 클로즈업컷",
};

export interface CutInput {
  kind: CutKind;
  analysis: ProductAnalysis;
  product: { buffer: Buffer; mime: string; filename: string };
  /** 같은 프로젝트에서 이미 만든 컷 설명 (장면이 겹치지 않게) */
  avoidScenes?: string[];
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

function sceneFor(input: CutInput): string {
  const scenes = input.analysis.usageScenes;
  const index = input.kind === "hero" ? 0 : input.kind === "usage" ? 1 : 2;
  const picked = scenes[index] ?? scenes[0] ?? "";
  return picked || (input.analysis.wearable ? "일상 외출" : "집 안에서 사용");
}

export function buildCutPrompt(input: CutInput): string {
  const { analysis, kind } = input;
  const product = analysis.mainProduct;
  const preserve = [
    `Use the exact product shown in the input photo: ${product}.`,
    "Reproduce it faithfully — same silhouette, proportions, color, material texture, hardware, stitching and label placement.",
    "Do not redesign it, do not change its color, do not add or remove parts, do not invent a brand logo.",
    "Do not include any text, watermark, price tag, or extra copies of the product.",
  ].join(" ");

  const koreanModel = "a Korean model in her late twenties with natural makeup and realistic skin texture";

  if (kind === "hero") {
    if (analysis.wearable) {
      return [
        preserve,
        `Create a premium editorial lifestyle photograph: ${koreanModel} naturally wearing or carrying this exact product while ${sceneFor(input)}, waist-up composition, soft natural daylight, shallow depth of field, candid relaxed pose, warm neutral color grading.`,
        "Ultra realistic commercial photography for a Korean online store detail page, vertical 3:4 framing, sharp focus on the product.",
      ].join(" ");
    }
    return [
      preserve,
      `Create a premium lifestyle photograph: ${koreanModel} holding and using this exact product by hand while ${sceneFor(input)}, natural indoor daylight, clean modern Korean home interior, waist-up composition, shallow depth of field.`,
      "Ultra realistic commercial photography, vertical 3:4 framing, sharp focus on the product in her hands.",
    ].join(" ");
  }

  if (kind === "usage") {
    return [
      preserve,
      `Create a second, different lifestyle photograph in another setting: the same product ${analysis.wearable ? "being used or worn" : "being used"} while ${sceneFor(input)}, mid-shot, ${analysis.wearable ? "walking outdoors in a quiet city street" : "on a tidy desk or kitchen counter"}, soft overcast daylight, natural candid moment, realistic proportions.`,
      "Premium commercial lifestyle photography, vertical 3:4 framing, product clearly visible and in focus, different angle and scene from a hero shot.",
    ].join(" ");
  }

  return [
    preserve,
    `Create a studio macro close-up product photograph of this exact product: ${analysis.details.slice(0, 3).join(", ") || "texture, stitching and finish"}.`,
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
  const prompt = buildCutPrompt(input);
  if (config.aiMock) {
    const { mockCutImage } = await import("./mock");
    const image = await mockCutImage(input.kind);
    const normalized = await normalize(image.buffer);
    return {
      ...normalized,
      provider: "mock",
      model: "mock",
      prompt,
      label: CUT_LABEL[input.kind],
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
        label: CUT_LABEL[input.kind],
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
