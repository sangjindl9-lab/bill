/**
 * 결제로 받은 요금제의 이용 기간(만료)과 사용량 집계 주기.
 *
 * - 결제 1회는 30일 이용권이다. 기간이 끝나면 무료 플랜으로 되돌린다.
 *   (예전에는 한 번 결제하면 플랜이 끝없이 유지됐다)
 * - 같은 요금제를 기간 안에 다시 결제하면 남은 기간 뒤로 30일이 이어 붙는다.
 * - 다른 요금제를 결제하면 그 시점부터 새 30일이 시작된다.
 * - 관리자가 회원 화면에서 직접 지정한 요금제는 기간 기록이 없어 만료되지 않는다(관리자가 바꿀 때까지 유지).
 *
 * 사용량(프로젝트 건수·재생성 크레딧)은
 * - 결제 이용권이 있으면 결제일부터 30일 단위 주기로,
 * - 없으면(무료·관리자 지정) 달력 월(UTC)로 센다.
 * 달력 월로만 세면 월말에 결제한 회원이 한 번 결제로 두 달 치 건수를 받게 된다.
 */
import type { Repositories } from "@/lib/repositories";

export const PLAN_TERM_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const TERM_MS = PLAN_TERM_DAYS * DAY_MS;

export interface PlanTerm {
  planId: string;
  startedAt: string;
  expiresAt: string;
}

function termKey(ownerKey: string): string {
  return `plan-term:${ownerKey}`;
}

function planKey(ownerKey: string): string {
  return `plan:${ownerKey}`;
}

export function readPlanTerm(repos: Repositories, ownerKey: string): PlanTerm | null {
  const raw = repos.settings.get(termKey(ownerKey));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PlanTerm>;
    if (!parsed.planId || !parsed.startedAt || !parsed.expiresAt) return null;
    if (!Number.isFinite(Date.parse(parsed.startedAt)) || !Number.isFinite(Date.parse(parsed.expiresAt))) return null;
    return { planId: parsed.planId, startedAt: parsed.startedAt, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function clearPlanTerm(repos: Repositories, ownerKey: string): void {
  repos.settings.remove(termKey(ownerKey));
}

/**
 * 지금 유효한 요금제 ID(저장된 원래 값).
 * 결제 이용 기간이 지났으면 이 자리에서 무료로 되돌리고 기간 기록을 지운다.
 */
export function currentPlanId(repos: Repositories, ownerKey: string, now = new Date()): string {
  const stored = repos.settings.get(planKey(ownerKey)) ?? "free";
  const term = readPlanTerm(repos, ownerKey);
  if (!term) return stored;
  if (term.planId !== stored) {
    // 결제 뒤에 관리자가 요금제를 바꿨다면 기간 기록은 더 이상 맞지 않는다.
    clearPlanTerm(repos, ownerKey);
    return stored;
  }
  if (Date.parse(term.expiresAt) > now.getTime()) return stored;
  repos.settings.set(planKey(ownerKey), "free");
  clearPlanTerm(repos, ownerKey);
  return "free";
}

/** 지금 유효한 결제 이용권(만료됐으면 null) */
export function activePlanTerm(repos: Repositories, ownerKey: string, now = new Date()): PlanTerm | null {
  currentPlanId(repos, ownerKey, now);
  return readPlanTerm(repos, ownerKey);
}

/** 결제 완료 시: 요금제를 적용하고 30일 이용 기간을 기록한다. */
export function grantPaidPlan(repos: Repositories, ownerKey: string, planId: string, now = new Date()): PlanTerm {
  const active = activePlanTerm(repos, ownerKey, now);
  const term: PlanTerm =
    active && active.planId === planId
      ? {
          planId,
          startedAt: active.startedAt,
          expiresAt: new Date(Date.parse(active.expiresAt) + TERM_MS).toISOString(),
        }
      : {
          planId,
          startedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + TERM_MS).toISOString(),
        };
  repos.settings.set(planKey(ownerKey), planId);
  repos.settings.set(termKey(ownerKey), JSON.stringify(term));
  return term;
}

export interface UsagePeriod {
  /** usage_counters.month · credit-extra 키에 쓰는 주기 이름 */
  key: string;
  startIso: string;
  /** 달력 월이면 다음 달 1일, 결제 주기면 다음 주기 시작 */
  endIso: string;
  /** 결제 이용권 주기인지(아니면 달력 월) */
  paidTerm: boolean;
}

/** UTC 기준 YYYY-MM */
export function calendarMonth(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 7);
}

/** 이 회원의 사용량을 세는 현재 주기 */
export function usagePeriod(repos: Repositories, ownerKey: string, now = new Date()): UsagePeriod {
  const term = activePlanTerm(repos, ownerKey, now);
  if (term) {
    const started = Date.parse(term.startedAt);
    const index = Math.max(0, Math.floor((now.getTime() - started) / TERM_MS));
    const start = started + index * TERM_MS;
    const startIso = new Date(start).toISOString();
    return {
      key: `T${startIso.slice(0, 10)}`,
      startIso,
      endIso: new Date(start + TERM_MS).toISOString(),
      paidTerm: true,
    };
  }
  const month = calendarMonth(now);
  return {
    key: month,
    startIso: `${month}-01T00:00:00.000Z`,
    endIso: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
    paidTerm: false,
  };
}
