import { aiFallbackEnabled, config, effectiveProviderOrder, geminiApiKey, hasGeminiKey, hasOpenaiKey, openaiApiKey } from "@/lib/config";
import { redactSecrets } from "@/lib/security/redact";

/**
 * 외부 AI 제공자 호출을 한 곳에 모은다.
 * - 1순위 Gemini → 2순위 OpenAI 자동 폴백 (설정으로 순서를 바꿀 수 있다)
 * - 어떤 오류 메시지에도 키를 남기지 않는다.
 */

export type ProviderId = "gemini" | "openai";

export interface ProviderAttempt {
  provider: ProviderId;
  model: string;
  ok: boolean;
  ms: number;
  error?: string;
}

export interface ChainResult<T> {
  value: T;
  provider: ProviderId;
  model: string;
  attempts: ProviderAttempt[];
}

export class ProviderChainError extends Error {
  readonly attempts: ProviderAttempt[];
  constructor(message: string, attempts: ProviderAttempt[]) {
    super(message);
    this.name = "ProviderChainError";
    this.attempts = attempts;
  }
}

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const OPENAI_BASE = "https://api.openai.com/v1";

function errorText(status: number, body: string): string {
  let detail = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string };
    if (typeof parsed.error === "string") detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
  } catch {
    // 본문이 JSON 이 아니면 그대로 쓴다.
  }
  return redactSecrets(`HTTP ${status}: ${detail.replace(/\s+/g, " ").slice(0, 220)}`);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!response.ok) throw new Error(errorText(response.status, text));
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("AI 응답을 읽지 못했습니다(JSON 형식 아님).");
  }
}

function combinedSignal(signal: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

/* ─────────────────────────── 텍스트·Vision ─────────────────────────── */

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
export type OpenAIPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export async function geminiText(opts: {
  model: string;
  system?: string;
  parts: GeminiPart[];
  temperature?: number;
  maxOutputTokens?: number;
  json?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  if (!hasGeminiKey()) throw new Error("Gemini 키가 설정되지 않았습니다.");
  // 503(네트워크 혼잡)은 잠시 뒤 한 번만 더 시도한다. 429(한도)는 바로 다음 제공자로 넘긴다.
  try {
    return await geminiTextOnce(opts);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("503") && !message.includes("UNAVAILABLE")) throw error;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return geminiTextOnce(opts);
  }
}

async function geminiTextOnce(opts: {
  model: string;
  system?: string;
  parts: GeminiPart[];
  temperature?: number;
  maxOutputTokens?: number;
  json?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const { signal, done } = combinedSignal(opts.signal, opts.timeoutMs ?? 90_000);
  try {
    const response = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(opts.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": geminiApiKey() },
      body: JSON.stringify({
        ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
        contents: [{ role: "user", parts: opts.parts }],
        generationConfig: {
          temperature: opts.temperature ?? 0.6,
          maxOutputTokens: opts.maxOutputTokens ?? 4096,
          ...(opts.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
      signal,
    });
    const json = await readJson(response);
    const candidates = (json.candidates ?? []) as {
      content?: { parts?: { text?: string }[] };
      finishReason?: string;
    }[];
    const text = (candidates[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("")
      .trim();
    if (!text) throw new Error(`Gemini 응답이 비어 있습니다(finishReason: ${candidates[0]?.finishReason ?? "-"}).`);
    return text;
  } finally {
    done();
  }
}

export async function openaiChat(opts: {
  model: string;
  system?: string;
  parts: OpenAIPart[];
  temperature?: number;
  json?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  if (!hasOpenaiKey()) throw new Error("OpenAI 키가 설정되지 않았습니다.");
  const { signal, done } = combinedSignal(opts.signal, opts.timeoutMs ?? 90_000);
  try {
    const response = await fetch(`${OPENAI_BASE}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${openaiApiKey()}` },
      body: JSON.stringify({
        model: opts.model,
        temperature: opts.temperature ?? 0.6,
        ...(opts.json ? { response_format: { type: "json_object" } } : {}),
        messages: [
          ...(opts.system ? [{ role: "system", content: opts.system }] : []),
          {
            role: "user",
            content: opts.parts.map((part) =>
              part.type === "text" ? part : { type: "image_url", image_url: part.image_url },
            ),
          },
        ],
      }),
      signal,
    });
    const json = await readJson(response);
    const choices = (json.choices ?? []) as { message?: { content?: string } }[];
    const text = choices[0]?.message?.content?.trim();
    if (!text) throw new Error("OpenAI 응답이 비어 있습니다.");
    return text;
  } finally {
    done();
  }
}

/* ─────────────────────────── 이미지 생성 ─────────────────────────── */

export interface ImageInput {
  buffer: Buffer;
  mime: string;
  filename: string;
}

export interface GeneratedImage {
  buffer: Buffer;
  mime: string;
}

export async function geminiImageEdit(opts: {
  model: string;
  prompt: string;
  image: ImageInput;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage> {
  if (!hasGeminiKey()) throw new Error("Gemini 키가 설정되지 않았습니다.");
  const { signal, done } = combinedSignal(opts.signal, opts.timeoutMs ?? 120_000);
  try {
    const response = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(opts.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": geminiApiKey() },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: opts.prompt },
              { inlineData: { mimeType: opts.image.mime, data: opts.image.buffer.toString("base64") } },
            ],
          },
        ],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
      signal,
    });
    const json = await readJson(response);
    const candidates = (json.candidates ?? []) as {
      content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
      finishReason?: string;
    }[];
    const parts = candidates[0]?.content?.parts ?? [];
    const imagePart = parts.find((part) => part.inlineData?.data);
    if (!imagePart?.inlineData?.data) {
      throw new Error(`Gemini 이미지 응답이 없습니다(finishReason: ${candidates[0]?.finishReason ?? "-"}).`);
    }
    return {
      buffer: Buffer.from(imagePart.inlineData.data, "base64"),
      mime: imagePart.inlineData.mimeType ?? "image/png",
    };
  } finally {
    done();
  }
}

export async function openaiImageEdit(opts: {
  model: string;
  prompt: string;
  image: ImageInput;
  size?: string;
  quality?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage> {
  if (!hasOpenaiKey()) throw new Error("OpenAI 키가 설정되지 않았습니다.");
  const { signal, done } = combinedSignal(opts.signal, opts.timeoutMs ?? 180_000);
  try {
    const form = new FormData();
    form.append("model", opts.model);
    form.append("prompt", opts.prompt);
    form.append("n", "1");
    form.append("size", opts.size ?? "1024x1536");
    form.append("quality", opts.quality ?? config.imageQuality);
    form.append("output_format", "png");
    form.append("image", new Blob([new Uint8Array(opts.image.buffer)], { type: opts.image.mime }), opts.image.filename);

    const response = await fetch(`${OPENAI_BASE}/images/edits`, {
      method: "POST",
      headers: { authorization: `Bearer ${openaiApiKey()}` },
      body: form,
      signal,
    });
    const json = await readJson(response);
    const data = (json.data ?? []) as { b64_json?: string }[];
    const base64 = data[0]?.b64_json;
    if (!base64) throw new Error("OpenAI 이미지 응답이 비어 있습니다.");
    return { buffer: Buffer.from(base64, "base64"), mime: "image/png" };
  } finally {
    done();
  }
}

/* ─────────────────────────── 체인 ─────────────────────────── */

export function providerOrder(): ProviderId[] {
  const first: ProviderId = effectiveProviderOrder() === "openai" ? "openai" : "gemini";
  const second: ProviderId = first === "gemini" ? "openai" : "gemini";
  return [first, second];
}

export function providerReady(provider: ProviderId): boolean {
  return provider === "gemini" ? hasGeminiKey() : hasOpenaiKey();
}

/**
 * 설정된 순서대로 시도하고, 실패하면 다음 제공자로 넘어간다.
 * 두 제공자 모두 실패하면 어떤 단계에서 왜 실패했는지 attempts 에 남긴다.
 */
export async function withProviderChain<T>(
  run: (provider: ProviderId) => Promise<{ value: T; model: string }>,
): Promise<ChainResult<T>> {
  const attempts: ProviderAttempt[] = [];
  const ready = providerOrder().filter(providerReady);
  // 폴백을 끄면 우선 공급자 하나만 시도한다.
  const order = aiFallbackEnabled() ? ready : ready.slice(0, 1);
  if (order.length === 0) {
    throw new ProviderChainError("AI 제공자 키가 설정되지 않았습니다( Gemini·OpenAI 모두 없음 ).", attempts);
  }
  for (const provider of order) {
    const startedAt = Date.now();
    try {
      const { value, model } = await run(provider);
      attempts.push({ provider, model, ok: true, ms: Date.now() - startedAt });
      return { value, provider, model, attempts };
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error));
      attempts.push({ provider, model: provider === "gemini" ? config.geminiTextModel : config.openaiTextModel, ok: false, ms: Date.now() - startedAt, error: message });
    }
  }
  const summary = attempts.map((attempt) => `${attempt.provider}: ${attempt.error ?? "실패"}`).join(" / ");
  throw new ProviderChainError(`이미지·카피 생성에 실패했습니다. ${summary}`, attempts);
}
