import path from "node:path";
import { randomBytes } from "node:crypto";

function resolveFromCwd(value: string | undefined, fallback: string): string {
  const target = value?.trim() || fallback;
  return path.isAbsolute(target) ? target : path.resolve(process.cwd(), target);
}

function mode<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  const normalized = value?.trim().toLowerCase();
  return (allowed as readonly string[]).includes(normalized ?? "") ? (normalized as T) : fallback;
}

const dataDir = resolveFromCwd(process.env.NDP_DATA_DIR, "./data");

export const APP_NAME = "누구나 상세 페이지";
export const APP_SLUG = "nuguna-detail-page";

export const config = {
  appName: APP_NAME,
  appSlug: APP_SLUG,
  dataDir,
  dbPath: resolveFromCwd(process.env.NDP_DB_PATH, path.join(dataDir, `${APP_SLUG}.db`)),
  storageDir: resolveFromCwd(process.env.NDP_STORAGE_DIR, path.join(dataDir, `${APP_SLUG}-storage`)),
  maxUploadBytes: Number(process.env.NDP_MAX_UPLOAD_MB || 15) * 1024 * 1024,
  aiMode: process.env.NDP_AI_MODE === "enabled" ? ("enabled" as const) : ("disabled" as const),
  /** 테스트용 고정 응답(외부 호출·비용 없음). 운영에서는 절대 켜지 않는다. */
  aiMock: process.env.NDP_AI_MOCK === "1",
  monthlyBudgetKrw: Number(process.env.NDP_AI_MONTHLY_BUDGET_KRW ?? 0),
  aiModel: process.env.NDP_AI_MODEL || "claude-sonnet-4-5",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",

  /** ── 카피·사진 분석(Vision) 제공자 체인: Gemini → OpenAI ── */
  geminiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
  openaiKey: process.env.OPENAI_API_KEY || "",
  geminiTextModel: process.env.NDP_GEMINI_TEXT_MODEL || "gemini-3.5-flash-lite",
  geminiImageModel: process.env.NDP_GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image",
  openaiTextModel: process.env.NDP_OPENAI_TEXT_MODEL || "gpt-4o-mini",
  openaiImageModel: process.env.NDP_OPENAI_IMAGE_MODEL || "gpt-image-2",
  /** auto: Gemini 먼저 시도하고 실패하면 OpenAI 로 넘어간다. */
  aiProviderOrder: mode(process.env.NDP_AI_PROVIDER_ORDER, ["auto", "gemini", "openai"] as const, "auto"),
  imageQuality: mode(process.env.NDP_IMAGE_QUALITY, ["low", "medium", "high"] as const, "medium"),
  /** 건당 예상 비용(원) — 예산 예약·표시에만 쓴다. */
  imageCostKrw: Number(process.env.NDP_IMAGE_COST_KRW ?? 250),
  copyCostKrw: Number(process.env.NDP_COPY_COST_KRW ?? 30),
  analysisCostKrw: Number(process.env.NDP_ANALYSIS_COST_KRW ?? 20),
  /** 생성 이미지 최대 변(px) */
  generatedImageWidth: Number(process.env.NDP_GENERATED_IMAGE_WIDTH ?? 1200),

  /** 이전 세션 호환: 연출 컷 어댑터(local | external | openai | gemini) */
  imageProviderMode: process.env.NDP_IMAGE_PROVIDER === "external" ? ("external" as const) : ("local" as const),
  /** 새 AI 착용컷 제공자 선택: auto | gemini | openai | local (기본 auto) */
  lifestyleProvider: mode(
    process.env.NDP_IMAGE_PROVIDER,
    ["auto", "gemini", "openai", "local", "external"] as const,
    "auto",
  ),
  imageProviderEndpoint: process.env.NDP_IMAGE_ENDPOINT || "",
  imageProviderKey: process.env.NDP_IMAGE_API_KEY || "",
  imageProviderCostKrw: Number(process.env.NDP_IMAGE_COST_KRW ?? 120),
  /** 번역 제공자: local(기본) | external(유료·미검증) */
  translateProvider: process.env.NDP_TRANSLATE_PROVIDER === "external" ? ("external" as const) : ("local" as const),
  translateEndpoint: process.env.NDP_TRANSLATE_ENDPOINT || "",
  translateKey: process.env.NDP_TRANSLATE_API_KEY || "",

  /** ── 메일 발송(Resend) — 회원가입 이메일 인증 ── */
  // 키는 Railway 환경변수로만 둔다. 없으면 인증번호 발송이 닫히고, 가입은 기존처럼 열린다.
  resendApiKey: (process.env.RESEND_API_KEY || "").trim(),
  mailFrom: (process.env.MAIL_FROM || "").trim() || "누구나 상세 페이지 <lee@ieumerp.kr>",

  /** ── Google 로그인(OAuth 2.0) ── */
  // 클라이언트 ID·시크릿은 Railway 환경변수로만 둔다(공개 저장소).
  googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),

  /** ── 관리자 · 회원 세션 ── */
  // 관리자 비밀번호는 환경변수(ADMIN_PW)로만 둔다. 값이 없으면 관리자 로그인은 닫힌다(코드에 기본 비밀번호를 두지 않는다).
  adminId: (process.env.ADMIN_ID || "admin").trim(),
  adminPw: (process.env.ADMIN_PW || "").trim(),
  // 운영에서 NDP_AUTH_SECRET 이 없으면 알려진 기본값 대신 프로세스마다 새 시크릿을 쓴다(위조 불가, 재시작 시 세션 만료).
  authSecret:
    (process.env.NDP_AUTH_SECRET || "").trim() ||
    (process.env.NODE_ENV === "production"
      ? randomBytes(32).toString("hex")
      : "ndp-dev-secret-change-in-production"),
};

/** Google 로그인이 설정돼 있는지 (버튼 노출·라우트 안내에 쓴다) */
export function hasGoogleLogin(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function hasAnthropicKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/**
 * 관리자 화면에서 저장한 AI 운영 설정으로 환경변수를 덮어쓴다.
 * DB 값은 프로세스가 시작될 때·저장될 때 이 함수로 반영되므로, 저장 직후 새 요청부터 효력이 있다.
 */
type AiProviderOrder = "auto" | "gemini" | "openai";
let aiEnabledOverride: boolean | null = null;
let providerOrderOverride: AiProviderOrder | null = null;
let budgetOverride: number | null = null;
let fallbackOverride: boolean | null = null;
const keyOverrides = { openai: "", gemini: "" };

export function applyAiRuntimeOverride(patch: {
  enabled?: boolean | null;
  providerOrder?: AiProviderOrder | null;
  monthlyBudgetKrw?: number | null;
  fallback?: boolean | null;
  keys?: { openai?: string; gemini?: string };
}): void {
  if (patch.enabled !== undefined) aiEnabledOverride = patch.enabled;
  if (patch.providerOrder !== undefined) providerOrderOverride = patch.providerOrder;
  if (patch.monthlyBudgetKrw !== undefined) budgetOverride = patch.monthlyBudgetKrw;
  if (patch.fallback !== undefined) fallbackOverride = patch.fallback;
  if (patch.keys?.openai) keyOverrides.openai = patch.keys.openai;
  if (patch.keys?.gemini) keyOverrides.gemini = patch.keys.gemini;
}

export function resetAiRuntimeOverride(): void {
  aiEnabledOverride = null;
  providerOrderOverride = null;
  budgetOverride = null;
  fallbackOverride = null;
  keyOverrides.openai = "";
  keyOverrides.gemini = "";
}

export function aiRuntimeSnapshot(): {
  enabled: boolean | null;
  providerOrder: AiProviderOrder | null;
  monthlyBudgetKrw: number | null;
  keyFromDb: { openai: boolean; gemini: boolean };
} {
  return {
    enabled: aiEnabledOverride,
    providerOrder: providerOrderOverride,
    monthlyBudgetKrw: budgetOverride,
    keyFromDb: { openai: Boolean(keyOverrides.openai), gemini: Boolean(keyOverrides.gemini) },
  };
}

/** AI 생성 가능 여부 — 관리자 설정이 있으면 그 값이 환경변수보다 우선한다. */
export function aiEnabled(): boolean {
  return aiEnabledOverride ?? config.aiMode === "enabled";
}

export function effectiveProviderOrder(): AiProviderOrder {
  return providerOrderOverride ?? config.aiProviderOrder;
}

export function effectiveMonthlyBudgetKrw(): number {
  return budgetOverride ?? config.monthlyBudgetKrw;
}

/** 우선 공급자 실패 시 다음 공급자로 넘어갈지 (관리자 설정) */
export function aiFallbackEnabled(): boolean {
  return fallbackOverride !== false;
}

/** 실제 호출에 쓰는 키 — 관리자 화면에서 저장한 키가 환경변수보다 우선한다. */
export function geminiApiKey(): string {
  return (keyOverrides.gemini || config.geminiKey).trim();
}

export function openaiApiKey(): string {
  return (keyOverrides.openai || config.openaiKey).trim();
}

export function hasGeminiKey(): boolean {
  return (keyOverrides.gemini || config.geminiKey).trim().length > 0;
}

export function hasOpenaiKey(): boolean {
  return (keyOverrides.openai || config.openaiKey).trim().length > 0;
}

/** 카피·분석(Vision)을 실제 외부 모델로 돌릴 수 있는지 */
export function hasVisionProvider(): boolean {
  if (!aiEnabled()) return false;
  if (config.aiMock) return true;
  const order = effectiveProviderOrder();
  if (order === "gemini") return hasGeminiKey();
  if (order === "openai") return hasOpenaiKey();
  return hasGeminiKey() || hasOpenaiKey();
}

/** 착용·연출·디테일 컷을 실제 생성할 수 있는지 */
export function hasImageProvider(): boolean {
  if (!aiEnabled()) return false;
  if (config.aiMock) return true;
  if (config.lifestyleProvider === "local") return false;
  if (config.lifestyleProvider === "gemini") return hasGeminiKey();
  if (config.lifestyleProvider === "openai") return hasOpenaiKey();
  return hasGeminiKey() || hasOpenaiKey();
}
