import { hashPassword, verifyPassword } from "@/lib/auth/tokens";
import {
  ADMIN_PASSWORD_KEY,
  AI_SETTINGS_KEY,
  DEFAULT_OPS_SETTINGS,
  DEFAULT_PLAN_POLICY,
  OPS_SETTINGS_KEY,
  type AiOpsLimits,
  type NoticeSettings,
  type OpsSettings,
  type PlanPolicy,
  type PlanPolicyRow,
  type ProviderTestResult,
} from "@/lib/domain/adminOps";
import { CREDIT_PACKS, PLANS, type PlanDefinition, type PlanId } from "@/lib/domain/phase23";
import {
  applyAiRuntimeOverride,
  config,
  effectiveMonthlyBudgetKrw,
  effectiveProviderOrder,
  hasGeminiKey,
  hasOpenaiKey,
} from "@/lib/config";
import type { Repositories } from "@/lib/repositories";
import { HttpError, badRequest } from "@/lib/security/errors";

const LAST_TEST_KEY = "ops:ai:lasttest";
const AI_KEY_PREFIX = "ai:key:";

/* ─────────────────────────── 일반 운영 설정 ─────────────────────────── */

function parseIntInRange(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function planRow(row: Partial<PlanPolicyRow> | undefined, fallback: PlanPolicyRow): PlanPolicyRow {
  return {
    priceKrw: parseIntInRange(row?.priceKrw, 0, 100_000_000, fallback.priceKrw),
    monthlyProjects: parseIntInRange(row?.monthlyProjects, 0, 100_000, fallback.monthlyProjects),
    name: typeof row?.name === "string" && row.name.trim() ? row.name.trim().slice(0, 40) : undefined,
  };
}

export function readOpsSettings(repos: Repositories): OpsSettings {
  const raw = repos.settings.get(OPS_SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_OPS_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<OpsSettings>;
    const plans = {} as PlanPolicy;
    for (const id of Object.keys(DEFAULT_PLAN_POLICY) as PlanId[]) {
      plans[id] = planRow(parsed.plans?.[id], DEFAULT_PLAN_POLICY[id]);
    }
    const notice = parsed.notice ?? DEFAULT_OPS_SETTINGS.notice;
    const maintenance = parsed.maintenance ?? DEFAULT_OPS_SETTINGS.maintenance;
    return {
      plans,
      signupBonusProjects: parseIntInRange(parsed.signupBonusProjects, 0, 10_000, 0),
      creditRollover: parsed.creditRollover !== false,
      notice: {
        enabled: Boolean(notice.enabled),
        text: String(notice.text ?? "").slice(0, 300),
        link: String(notice.link ?? "").slice(0, 500),
        level: notice.level === "warn" ? "warn" : "info",
      },
      maintenance: {
        enabled: Boolean(maintenance.enabled),
        message: String(maintenance.message ?? DEFAULT_OPS_SETTINGS.maintenance.message).slice(0, 500),
      },
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { ...DEFAULT_OPS_SETTINGS };
  }
}

export interface OpsSettingsPatch {
  plans?: Partial<Record<PlanId, Partial<PlanPolicyRow>>>;
  signupBonusProjects?: number;
  creditRollover?: boolean;
  notice?: Partial<NoticeSettings>;
  maintenance?: Partial<{ enabled: boolean; message: string }>;
}

export function saveOpsSettings(repos: Repositories, patch: OpsSettingsPatch): OpsSettings {
  const current = readOpsSettings(repos);
  const plans = { ...current.plans };
  if (patch.plans) {
    for (const id of Object.keys(DEFAULT_PLAN_POLICY) as PlanId[]) {
      const incoming = patch.plans[id];
      if (!incoming) continue;
      const merged = planRow({ ...plans[id], ...incoming }, DEFAULT_PLAN_POLICY[id]);
      // 무료 플랜은 0원을 유지한다. 유료 플랜 가격이 0이 되면 결제 상품이 사라지므로 막는다.
      if (id !== "free" && merged.priceKrw === 0) {
        throw badRequest(`${PLANS.find((plan) => plan.id === id)?.name ?? id} 요금은 0원으로 둘 수 없습니다.`);
      }
      plans[id] = merged;
    }
  }
  const next: OpsSettings = {
    plans,
    signupBonusProjects:
      patch.signupBonusProjects === undefined
        ? current.signupBonusProjects
        : parseIntInRange(patch.signupBonusProjects, 0, 10_000, current.signupBonusProjects),
    creditRollover: patch.creditRollover === undefined ? current.creditRollover : Boolean(patch.creditRollover),
    notice: {
      enabled: patch.notice?.enabled === undefined ? current.notice.enabled : Boolean(patch.notice.enabled),
      text: patch.notice?.text === undefined ? current.notice.text : String(patch.notice.text).slice(0, 300),
      link: patch.notice?.link === undefined ? current.notice.link : String(patch.notice.link).slice(0, 500),
      level: patch.notice?.level === "warn" ? "warn" : patch.notice?.level === "info" ? "info" : current.notice.level,
    },
    maintenance: {
      enabled:
        patch.maintenance?.enabled === undefined ? current.maintenance.enabled : Boolean(patch.maintenance.enabled),
      message:
        patch.maintenance?.message === undefined
          ? current.maintenance.message
          : String(patch.maintenance.message).slice(0, 500),
    },
    updatedAt: new Date().toISOString(),
  };
  if (next.notice.enabled && !next.notice.text.trim()) {
    throw badRequest("공지 배너를 켜려면 문구를 입력해 주세요.");
  }
  repos.settings.set(OPS_SETTINGS_KEY, JSON.stringify(next));
  return next;
}

/** 요청을 처리할 때 DB 운영 설정을 런타임(예산·AI on/off)에 반영한다. */
export function syncRuntimeOps(repos: Repositories): void {
  const ai = readAiOpsRaw(repos);
  applyAiRuntimeOverride({
    enabled: ai.enabled,
    providerOrder: ai.providerOrder,
    monthlyBudgetKrw: ai.monthlyBudgetKrw,
    fallback: ai.fallback,
    keys: {
      openai: repos.settings.get(`${AI_KEY_PREFIX}openai`) ?? undefined,
      gemini: repos.settings.get(`${AI_KEY_PREFIX}gemini`) ?? undefined,
    },
  });
}

/** 관리자 설정을 반영한 실제 요금제 목록 (랜딩·요금제 페이지·결제·회원 관리가 같이 쓴다). */
export function effectivePlans(repos: Repositories): PlanDefinition[] {
  const policy = readOpsSettings(repos).plans;
  return PLANS.map((plan) => {
    const row = policy[plan.id];
    const monthlyProjects = row.monthlyProjects;
    return {
      ...plan,
      name: row.name?.trim() || plan.name,
      priceKrw: row.priceKrw,
      monthlyProjects,
      overageKrw: plan.overageKrw,
      // 포함 건수가 바뀌면 기능 설명의 "월 N건" 표기도 같이 바꾼다.
      features: plan.features.map((feature) =>
        /^AI 상세페이지 월 [\d,]+건$/.test(feature) ? `AI 상세페이지 월 ${monthlyProjects.toLocaleString("ko-KR")}건` : feature,
      ),
    };
  });
}

export function effectivePlan(repos: Repositories, planId: string): PlanDefinition {
  return effectivePlans(repos).find((plan) => plan.id === planId) ?? effectivePlans(repos)[0];
}

export function effectiveCreditPacks(repos: Repositories) {
  return CREDIT_PACKS;
}

/** 로그인 전에도 읽을 수 있는 공개 운영 상태 (공지 배너·점검 안내) */
export function publicOps(repos: Repositories): {
  notice: NoticeSettings;
  maintenance: { enabled: boolean; message: string };
} {
  const ops = readOpsSettings(repos);
  return {
    notice: ops.notice.enabled ? ops.notice : { ...ops.notice, enabled: false },
    maintenance: ops.maintenance,
  };
}

/* ─────────────────────────── AI 운영 설정 ─────────────────────────── */

interface StoredAiOps {
  enabled: boolean;
  providerOrder: "auto" | "gemini" | "openai";
  fallback: boolean;
  monthlyBudgetKrw: number;
  perUserDailyLimit: number;
  perUserMonthlyLimit: number;
  imageCostKrw: number;
  copyCostKrw: number;
  analysisCostKrw: number;
  updatedAt: string | null;
}

function readAiOpsRaw(repos: Repositories): StoredAiOps {
  const raw = repos.settings.get(AI_SETTINGS_KEY);
  const base: StoredAiOps = {
    enabled: config.aiMode === "enabled",
    providerOrder: config.aiProviderOrder,
    fallback: true,
    monthlyBudgetKrw: config.monthlyBudgetKrw,
    perUserDailyLimit: 0,
    perUserMonthlyLimit: 0,
    imageCostKrw: config.imageCostKrw,
    copyCostKrw: config.copyCostKrw,
    analysisCostKrw: config.analysisCostKrw,
    updatedAt: null,
  };
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAiOps>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : base.enabled,
      providerOrder:
        parsed.providerOrder === "gemini" || parsed.providerOrder === "openai" || parsed.providerOrder === "auto"
          ? parsed.providerOrder
          : base.providerOrder,
      fallback: parsed.fallback !== false,
      monthlyBudgetKrw: parseIntInRange(parsed.monthlyBudgetKrw, 0, 1_000_000_000, base.monthlyBudgetKrw),
      perUserDailyLimit: parseIntInRange(parsed.perUserDailyLimit, 0, 100_000, 0),
      perUserMonthlyLimit: parseIntInRange(parsed.perUserMonthlyLimit, 0, 1_000_000, 0),
      imageCostKrw: parseIntInRange(parsed.imageCostKrw, 0, 1_000_000, base.imageCostKrw),
      copyCostKrw: parseIntInRange(parsed.copyCostKrw, 0, 1_000_000, base.copyCostKrw),
      analysisCostKrw: parseIntInRange(parsed.analysisCostKrw, 0, 1_000_000, base.analysisCostKrw),
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return base;
  }
}

function keySource(envValue: string, dbValue: string | null): "env" | "db" | "none" {
  if (dbValue) return "db";
  return envValue.trim() ? "env" : "none";
}

function maskKey(value: string): string {
  if (!value) return "";
  if (value.length <= 10) return "*".repeat(value.length);
  return `${value.slice(0, 4)}${"*".repeat(Math.min(12, value.length - 8))}${value.slice(-4)}`;
}

export function readAiOps(repos: Repositories): AiOpsLimits {
  const stored = readAiOpsRaw(repos);
  const dbOpenai = repos.settings.get(`${AI_KEY_PREFIX}openai`);
  const dbGemini = repos.settings.get(`${AI_KEY_PREFIX}gemini`);
  return {
    ...stored,
    keySource: {
      openai: keySource(config.openaiKey, dbOpenai),
      gemini: keySource(config.geminiKey, dbGemini),
    },
  };
}

export interface AiOpsPatch {
  enabled?: boolean;
  providerOrder?: "auto" | "gemini" | "openai";
  fallback?: boolean;
  monthlyBudgetKrw?: number;
  perUserDailyLimit?: number;
  perUserMonthlyLimit?: number;
  /** 새 키를 넣을 때만 보낸다. "-" 는 DB 키 삭제(환경변수 키로 되돌림) */
  openaiKey?: string;
  geminiKey?: string;
}

export function saveAiOps(repos: Repositories, patch: AiOpsPatch): AiOpsLimits {
  const current = readAiOpsRaw(repos);
  const next: StoredAiOps = {
    enabled: patch.enabled === undefined ? current.enabled : Boolean(patch.enabled),
    providerOrder:
      patch.providerOrder === "gemini" || patch.providerOrder === "openai" || patch.providerOrder === "auto"
        ? patch.providerOrder
        : current.providerOrder,
    fallback: patch.fallback === undefined ? current.fallback : Boolean(patch.fallback),
    monthlyBudgetKrw: parseIntInRange(patch.monthlyBudgetKrw, 0, 1_000_000_000, current.monthlyBudgetKrw),
    perUserDailyLimit: parseIntInRange(patch.perUserDailyLimit, 0, 100_000, current.perUserDailyLimit),
    perUserMonthlyLimit: parseIntInRange(patch.perUserMonthlyLimit, 0, 1_000_000, current.perUserMonthlyLimit),
    imageCostKrw: current.imageCostKrw,
    copyCostKrw: current.copyCostKrw,
    analysisCostKrw: current.analysisCostKrw,
    updatedAt: new Date().toISOString(),
  };

  const updateKey = (provider: "openai" | "gemini", value: string | undefined) => {
    if (value === undefined) return;
    const trimmed = value.trim();
    if (trimmed === "-") {
      repos.settings.remove(`${AI_KEY_PREFIX}${provider}`);
      return;
    }
    if (!trimmed) return;
    if (trimmed.length < 12) throw badRequest(`${provider === "openai" ? "OpenAI" : "Gemini"} 키가 너무 짧습니다.`);
    repos.settings.set(`${AI_KEY_PREFIX}${provider}`, trimmed);
  };
  updateKey("openai", patch.openaiKey);
  updateKey("gemini", patch.geminiKey);

  repos.settings.set(AI_SETTINGS_KEY, JSON.stringify(next));
  syncRuntimeOps(repos);
  return readAiOps(repos);
}

/** 공급자 연결 테스트 — 실제 키로 최소 요청만 보낸다(과금 없는 목록 조회). */
export async function testProvider(repos: Repositories, provider: "openai" | "gemini"): Promise<ProviderTestResult> {
  syncRuntimeOps(repos);
  const dbKey = repos.settings.get(`${AI_KEY_PREFIX}${provider}`) ?? "";
  const key = dbKey || (provider === "openai" ? config.openaiKey : config.geminiKey).trim();
  const started = Date.now();
  const testedAt = new Date().toISOString();
  if (!key) {
    const result: ProviderTestResult = {
      provider,
      ok: false,
      status: null,
      latencyMs: 0,
      message: "저장된 키가 없습니다. 환경변수 또는 관리자 화면에서 키를 먼저 등록해 주세요.",
      testedAt,
    };
    storeTestResult(repos, result);
    return result;
  }

  try {
    const response =
      provider === "openai"
        ? await fetch("https://api.openai.com/v1/models", {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(12_000),
          })
        : await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
            headers: { "x-goog-api-key": key },
            signal: AbortSignal.timeout(12_000),
          });
    const latencyMs = Date.now() - started;
    const text = await response.text().catch(() => "");
    let message = response.ok ? "연결됨 · 키가 유효합니다." : `연결 실패 (HTTP ${response.status})`;
    if (!response.ok) {
      try {
        const body = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        const detail = typeof body.error === "string" ? body.error : (body.error?.message ?? body.message);
        if (detail) message = `연결 실패 (HTTP ${response.status}) · ${String(detail).slice(0, 180)}`;
      } catch {
        if (text) message = `연결 실패 (HTTP ${response.status}) · ${text.slice(0, 120)}`;
      }
    }
    const result: ProviderTestResult = { provider, ok: response.ok, status: response.status, latencyMs, message, testedAt };
    storeTestResult(repos, result);
    return result;
  } catch (error) {
    const result: ProviderTestResult = {
      provider,
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      message: error instanceof Error ? `요청 실패: ${error.message}` : "요청 실패",
      testedAt,
    };
    storeTestResult(repos, result);
    return result;
  }
}

function storeTestResult(repos: Repositories, result: ProviderTestResult): void {
  const raw = repos.settings.get(LAST_TEST_KEY);
  let current: Record<string, ProviderTestResult> = {};
  if (raw) {
    try {
      current = JSON.parse(raw) as Record<string, ProviderTestResult>;
    } catch {
      current = {};
    }
  }
  current[result.provider] = result;
  repos.settings.set(LAST_TEST_KEY, JSON.stringify(current));
}

export function lastTestResults(repos: Repositories): { openai: ProviderTestResult | null; gemini: ProviderTestResult | null } {
  const raw = repos.settings.get(LAST_TEST_KEY);
  if (!raw) return { openai: null, gemini: null };
  try {
    const parsed = JSON.parse(raw) as Record<string, ProviderTestResult>;
    return { openai: parsed.openai ?? null, gemini: parsed.gemini ?? null };
  } catch {
    return { openai: null, gemini: null };
  }
}

/** 화면 표시용 키 마스킹 — 실제 키는 절대 API 응답에 담지 않는다. */
export function maskedKeyStatus(repos: Repositories): {
  openai: { masked: string; source: "env" | "db" | "none" };
  gemini: { masked: string; source: "env" | "db" | "none" };
} {
  const dbOpenai = repos.settings.get(`${AI_KEY_PREFIX}openai`) ?? "";
  const dbGemini = repos.settings.get(`${AI_KEY_PREFIX}gemini`) ?? "";
  return {
    openai: {
      masked: maskKey(dbOpenai || config.openaiKey),
      source: dbOpenai ? "db" : config.openaiKey ? "env" : "none",
    },
    gemini: {
      masked: maskKey(dbGemini || config.geminiKey),
      source: dbGemini ? "db" : config.geminiKey ? "env" : "none",
    },
  };
}

/* ─────────────────────────── AI 사용 한도 ─────────────────────────── */

function dayStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** 회원 1인당 하루/월 생성 한도를 넘으면 외부 호출 전에 막는다. */
export function assertAiQuota(repos: Repositories, ownerKey: string, now = new Date()): void {
  const ops = readAiOps(repos);
  if (!ops.enabled) {
    throw new HttpError(503, "관리자가 AI 생성을 잠시 꺼 두었습니다. 잠시 후 다시 시도해 주세요.", "ai_off");
  }
  if (ops.perUserDailyLimit > 0) {
    const usedToday = repos.aiRuns.countByOwnerSince(ownerKey, dayStart(now));
    if (usedToday >= ops.perUserDailyLimit) {
      throw new HttpError(
        429,
        `오늘 AI 생성 한도(${ops.perUserDailyLimit}건)를 모두 사용했습니다. 내일 다시 시도해 주세요.`,
        "daily_limit",
      );
    }
  }
  if (ops.perUserMonthlyLimit > 0) {
    const usedMonth = repos.aiRuns.countByOwnerSince(ownerKey, monthStart(now));
    if (usedMonth >= ops.perUserMonthlyLimit) {
      throw new HttpError(
        429,
        `이번 달 AI 생성 한도(${ops.perUserMonthlyLimit}건)를 모두 사용했습니다.`,
        "monthly_limit",
      );
    }
  }
}

/* ─────────────────────────── 관리자 비밀번호 ─────────────────────────── */

export function hasCustomAdminPassword(repos: Repositories): boolean {
  return Boolean(repos.settings.get(ADMIN_PASSWORD_KEY));
}

export function setAdminPassword(repos: Repositories, currentPassword: string, nextPassword: string): void {
  const stored = repos.settings.get(ADMIN_PASSWORD_KEY);
  const currentOk = stored ? verifyPassword(currentPassword, stored) : currentPassword === config.adminPw;
  if (!currentOk) throw badRequest("현재 비밀번호가 맞지 않습니다.");
  if (nextPassword.length < 8) throw badRequest("새 비밀번호는 8자 이상으로 정해 주세요.");
  if (nextPassword === currentPassword) throw badRequest("지금과 다른 비밀번호를 입력해 주세요.");
  repos.settings.set(ADMIN_PASSWORD_KEY, hashPassword(nextPassword));
}

export function resetAdminPassword(repos: Repositories): void {
  repos.settings.remove(ADMIN_PASSWORD_KEY);
}

export function verifyStoredAdminPassword(repos: Repositories, password: string): boolean | null {
  const stored = repos.settings.get(ADMIN_PASSWORD_KEY);
  if (!stored) return null;
  return verifyPassword(password, stored);
}

/** 예산·공급자 순서 표시용 요약 */
export function aiRuntimeSummary(repos: Repositories) {
  syncRuntimeOps(repos);
  return {
    enabled: readAiOps(repos).enabled,
    providerOrder: effectiveProviderOrder(),
    monthlyBudgetKrw: effectiveMonthlyBudgetKrw(),
    hasOpenai: hasOpenaiKey(),
    hasGemini: hasGeminiKey(),
  };
}
