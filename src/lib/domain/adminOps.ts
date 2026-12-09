import type { PlanId } from "./phase23";

/**
 * 관리자 운영 설정 — DB(settings)에 JSON 하나로 저장한다.
 * 값이 없으면 환경변수·기본 요금제(PLANS)를 그대로 쓴다.
 */

export const OPS_SETTINGS_KEY = "ops:settings";
export const AI_SETTINGS_KEY = "ops:ai";
export const ADMIN_PASSWORD_KEY = "admin:password-hash";

export type RevenuePeriod = "today" | "week" | "month" | "all";

export const REVENUE_PERIOD_LABEL: Record<RevenuePeriod, string> = {
  today: "오늘",
  week: "이번 주",
  month: "이번 달",
  all: "전체",
};

export interface PlanPolicyRow {
  /** 월 요금(원). 무료 요금제는 0 */
  priceKrw: number;
  /** 월 포함 건수 */
  monthlyProjects: number;
  /** 이름을 바꾸고 싶을 때만 저장한다. 비우면 기본 이름 */
  name?: string;
}

export type PlanPolicy = Record<PlanId, PlanPolicyRow>;

export interface NoticeSettings {
  enabled: boolean;
  text: string;
  link: string;
  /** info | warn */
  level: "info" | "warn";
}

export interface MaintenanceSettings {
  enabled: boolean;
  message: string;
}

export interface OpsSettings {
  plans: PlanPolicy;
  /** 신규 가입 무료 체험 크레딧(건) */
  signupBonusProjects: number;
  /** 크레딧 이월 여부 (안내·표시용) */
  creditRollover: boolean;
  notice: NoticeSettings;
  maintenance: MaintenanceSettings;
  updatedAt: string | null;
}

export const DEFAULT_PLAN_POLICY: PlanPolicy = {
  free: { priceKrw: 0, monthlyProjects: 1 },
  starter: { priceKrw: 19_900, monthlyProjects: 10 },
  pro: { priceKrw: 49_000, monthlyProjects: 30 },
  agency: { priceKrw: 129_000, monthlyProjects: 100 },
};

export const DEFAULT_OPS_SETTINGS: OpsSettings = {
  plans: DEFAULT_PLAN_POLICY,
  signupBonusProjects: 0,
  creditRollover: true,
  notice: { enabled: false, text: "", link: "", level: "info" },
  maintenance: { enabled: false, message: "더 나은 서비스를 위해 잠시 점검 중입니다. 곧 다시 열겠습니다." },
  updatedAt: null,
};

/* ─────────────────────────── AI 운영 설정 ─────────────────────────── */

export interface AiOpsLimits {
  /** AI 생성 On/Off — 끄면 사진 분석·카피·이미지 호출을 막는다 */
  enabled: boolean;
  /** 공급자 우선순위: auto(설정된 순서) | gemini | openai */
  providerOrder: "auto" | "gemini" | "openai";
  /** 우선 공급자가 실패하면 다음 공급자로 넘어갈지 */
  fallback: boolean;
  /** 월 AI 예산 상한(원) */
  monthlyBudgetKrw: number;
  /** 회원 1인당 하루 생성 한도(건). 0 = 제한 없음 */
  perUserDailyLimit: number;
  /** 회원 1인당 월 생성 한도(건). 0 = 제한 없음 */
  perUserMonthlyLimit: number;
  imageCostKrw: number;
  copyCostKrw: number;
  analysisCostKrw: number;
  updatedAt: string | null;
  /** 키 출처: env | db | none (키 값 자체는 내려보내지 않는다) */
  keySource: { openai: "env" | "db" | "none"; gemini: "env" | "db" | "none" };
}

export interface ProviderTestResult {
  provider: "openai" | "gemini";
  ok: boolean;
  status: number | null;
  latencyMs: number;
  message: string;
  testedAt: string;
}
