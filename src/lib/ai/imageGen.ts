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
import { encodePhash, isNearDuplicate, perceptualHash, phashDistance } from "@/lib/photos/similarity";

/**
 * 업로드한 실제 상품 사진을 입력으로 OpenAI/Gemini 이미지 편집을 호출해
 * 같은 제품이 유지된 착용·사용컷, 상황 연출컷, 디테일 컷, 추가 연출컷을 만든다.
 * 1순위 Gemini → 실패 시 OpenAI 자동 폴백.
 *
 * 장면은 상품 성격(productCategory)에 따라 달라진다.
 *  - 타이어·자동차 부품: 차량에 장착된 모습 (사람이 실내에서 들고 서는 장면 금지)
 *  - 전자제품: 실제 설치 공간에서 작동하는 모습
 *  - 비타민·건강식품: 밝은 식탁·주방에서 섭취 준비 장면
 *  - 패션: 모델이 착용·소지한 모습
 *
 * 네 컷은 서로 다른 사진이어야 한다. 원본 사진을 그대로 되돌려 주거나(거울상 포함)
 * 앞서 만든 컷과 지문(퍼셉추얼 해시)이 비슷하면 같은 프롬프트로 "변형"을 지시해
 * 한 번 더 만들고, 그래도 같으면 duplicate 로 표시해 블록 배치에서 뺀다.
 */

export type CutKind = "hero" | "usage" | "detail" | "extra";

export const CUT_KINDS: CutKind[] = ["hero", "usage", "detail", "extra"];

export function isCutKind(value: unknown): value is CutKind {
  return typeof value === "string" && (CUT_KINDS as string[]).includes(value);
}

/** 카테고리를 모를 때 쓰는 기본 라벨 (plan 이 있으면 cutLabel 사용) */
export const CUT_LABEL: Record<CutKind, string> = {
  hero: "메인 사용 연출컷",
  usage: "상황별 활용컷",
  detail: "디테일 클로즈업컷",
  extra: "추가 연출컷",
};

export interface CutInput {
  kind: CutKind;
  analysis: ProductAnalysis;
  product: { buffer: Buffer; mime: string; filename: string };
  /** 같은 프로젝트에서 이미 만든 컷 설명 (장면이 겹치지 않게) */
  avoidScenes?: string[];
  /** 카테고리 계획 (없으면 분석 결과로 만든다) */
  plan?: CategoryPlan;
  /** 이미 만든 컷·원본 사진의 지문(encodePhash) — 같거나 비슷하면 다시 만든다 */
  avoidHashes?: string[];
  /** 원본 사진 지문 — 결과가 원본을 그대로 되돌린 경우도 잡는다 */
  sourceHash?: string;
  /** 중복일 때 다시 만들 횟수 (기본 1회, 비용이 두 배가 되므로 1회를 넘기지 않는다) */
  maxRetries?: number;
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
  /** 결과 사진 지문 (photos.phash 로 저장) */
  hash: string;
  /** 원본·다른 컷과 같은 사진으로 판정됐는지 */
  duplicate: boolean;
  /** 가장 가까웠던 사진의 지문 거리 */
  nearestDistance: number;
}

function planOf(input: CutInput): CategoryPlan {
  return input.plan ?? buildCategoryPlan(input.analysis);
}

/**
 * 컷마다 카메라 위치·거리·구도를 못 박아 둔다.
 * "다른 사진"이라는 말만으로는 모델이 원본 구도를 그대로 쓰기 때문에,
 * 컷별로 눈높이·거리·방향을 숫자처럼 다르게 지정한다.
 */
const COMPOSITION: Record<CutKind, string> = {
  hero: "Camera: eye level, 3/4 front view of the product, medium distance so the whole product and its surroundings are readable, vertical 3:4 frame.",
  usage: "Camera: a different position and distance from the first shot — step back for a wider mid-shot from the product's other side, so the room and the way the product is used are visible.",
  detail: "Camera: extreme close-up, lens almost touching the surface, 45-degree top angle, the material texture fills the entire frame edge to edge.",
  extra: "Camera: straight top-down (90 degrees, bird's eye) or low angle — never the same height as the first shot — framing the product together with its packaging or included parts.",
};

function antiRepeat(kind: CutKind): string {
  return [
    `This is the "${CUT_LABEL[kind]}" cut, one of four different photographs made for the same product detail page.`,
    "It must not look like a copy of the input photo or of the other cuts: use a different background, a different camera distance, a different light direction and a different frame layout.",
    "Do not simply mirror, crop, zoom or re-light the input photo.",
  ].join(" ");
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
    COMPOSITION[kind],
    antiRepeat(kind),
    input.avoidScenes && input.avoidScenes.length > 0
      ? `Already used in this page (do not repeat these shots): ${input.avoidScenes.slice(0, 3).join(" / ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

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
      `Create a second, clearly different lifestyle photograph in another realistic setting: the same product in use, ${personLine}, while ${plan.usageScene}, mid-shot, different angle, distance and setting from the first photo, natural light, realistic proportions.`,
      "Premium commercial lifestyle photography, vertical 3:4 framing, product clearly visible and in focus.",
      framing,
    ].join(" ");
  }

  if (kind === "extra") {
    return [
      preserve,
      `Create one more, clearly different commercial photograph for this same product: ${plan.extraScene}.`,
      "The product stays identical; the composition, camera height and background are new, with the packaging or included parts giving context. No people, no hands, no text overlay.",
      "Premium e-commerce photography, vertical 3:4 framing, crisp focus, soft even light.",
      framing,
    ].join(" ");
  }

  return [
    preserve,
    `Create an extreme macro close-up product photograph of this exact product: ${plan.detailScene}.`,
    "Camera very close, 45-degree angle, seamless warm off-white studio background, soft shadow, crisp detail on material texture and craftsmanship. The product surface must fill the frame — not a full-product or lifestyle view.",
    "Square 1:1 framing, high-end e-commerce detail cut, no model, no hands, no text.",
    framing,
  ].join(" ");
}

async function normalize(buffer: Buffer): Promise<{ buffer: Buffer; width: number; height: number; mime: string }> {
  const image = sharp(buffer, { failOn: "error" }).rotate();
  const meta = await image.metadata();
  const width = Math.min(config.generatedImageWidth, meta.width ?? config.generatedImageWidth);
  const out = await sharp(buffer, { failOn: "error" })
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .jpeg({ quality: 92, mozjpeg: true })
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
  if (config.aiMock) {
    const { mockCutImage } = await import("./mock");
    const image = await mockCutImage(input.kind);
    const prompt = buildCutPrompt(input);
    const normalized = await normalize(image.buffer);
    const hash = encodePhash(await perceptualHash(normalized.buffer));
    return {
      ...normalized,
      provider: "mock",
      model: "mock",
      prompt,
      label,
      attempts: [{ provider: "gemini", model: "mock", ok: true, ms: 1 }],
      notes: ["테스트용 고정 이미지(NDP_AI_MOCK=1)입니다."],
      hash,
      duplicate: false,
      nearestDistance: 64,
    };
  }

  const order = providerOrder().filter(providerReady);
  if (order.length === 0) throw new Error("이미지 생성 키가 설정되지 않았습니다( Gemini·OpenAI 모두 없음 ).");

  const attempts: ProviderAttempt[] = [];
  const notes: string[] = [];
  const maxAttempts = 1 + Math.max(0, Math.min(1, input.maxRetries ?? 1));
  let lastError = "";

  for (let round = 1; round <= maxAttempts; round++) {
    const prompt =
      round === 1
        ? buildCutPrompt({ ...input, plan })
        : [
            buildCutPrompt({ ...input, plan }),
            `Variation pass ${round}: the last result was too similar to a photo already in this page. Change the camera position and distance noticeably (${COMPOSITION[input.kind]}), change the background and the light direction, and keep the product itself identical.`,
          ].join(" ");

    let generated: { buffer: Buffer; mime: string; provider: ProviderId; model: string } | null = null;
    for (const provider of order) {
      const model = provider === "gemini" ? config.geminiImageModel : config.openaiImageModel;
      const startedAt = Date.now();
      try {
        const output =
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
        attempts.push({ provider, model, ok: true, ms: Date.now() - startedAt });
        generated = { ...output, provider, model };
        break;
      } catch (error) {
        lastError = redactSecrets(error instanceof Error ? error.message : String(error));
        attempts.push({ provider, model, ok: false, ms: Date.now() - startedAt, error: lastError });
      }
    }
    if (!generated) break;

    const normalized = await normalize(generated.buffer);
    const hash = encodePhash(await perceptualHash(normalized.buffer));
    const candidates = [...(input.avoidHashes ?? []), ...(input.sourceHash ? [input.sourceHash] : [])].filter(Boolean);
    const distances = candidates.map((other) => phashDistance(hash, other));
    const nearestDistance = distances.length > 0 ? Math.min(...distances) : 64;
    const duplicate = distances.some((distance) => distance <= 10);

    if (!duplicate || round === maxAttempts) {
      if (duplicate) {
        notes.push(
          `원본 사진이나 앞서 만든 컷과 거의 같은 사진으로 판정됐습니다(거리 ${nearestDistance}). 이 컷은 페이지 배치에서 제외합니다.`,
        );
      } else if (round > 1) {
        notes.push(`${round}번째 시도에서 다른 사진으로 만들어졌습니다.`);
      }
      return {
        ...normalized,
        provider: generated.provider === "gemini" ? `gemini_${generated.model}` : `openai_${generated.model}`,
        model: generated.model,
        prompt,
        label,
        attempts,
        notes,
        hash,
        duplicate,
        nearestDistance,
      };
    }

    notes.push(`결과가 기존 사진과 비슷해(거리 ${nearestDistance}) 한 번 더 만들었습니다.`);
  }

  const summary = attempts.map((attempt) => `${attempt.provider}(${attempt.model}) ${attempt.error ?? "실패"}`).join(" / ");
  throw new Error(`이미지를 만들지 못했습니다. ${summary || lastError}`);
}

/** 디테일컷 원본으로 쓸 확대 크롭 — 모델이 전체 구도가 아니라 표면을 보게 만든다. */
export async function cropForDetail(
  buffer: Buffer,
  options: { ratio?: number } = {},
): Promise<{ buffer: Buffer; mime: string }> {
  const ratio = Math.min(0.9, Math.max(0.35, options.ratio ?? 0.6));
  const meta = await sharp(buffer, { failOn: "error" }).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 200 || height < 200) return { buffer, mime: "image/jpeg" };
  const cropWidth = Math.round(width * ratio);
  const cropHeight = Math.round(height * ratio);
  const left = Math.round((width - cropWidth) / 2);
  const top = Math.round((height - cropHeight) / 2);
  const out = await sharp(buffer, { failOn: "error" })
    .rotate()
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .resize({ width: Math.min(1024, cropWidth * 2), withoutEnlargement: false })
    .jpeg({ quality: 92 })
    .toBuffer();
  return { buffer: out, mime: "image/jpeg" };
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

export { isNearDuplicate };
