import { CREDIT_RULE_NO_ROLLOVER, CREDIT_RULES, type CreditPack, type PlanDefinition, type PlanId } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";
import { effectiveCreditPacks, effectivePlans, readAiOps } from "@/lib/services/opsService";
import { isTrialConsumed } from "@/lib/security/trial";
import { projectsUsedThisMonth, usageMonth } from "./usage";
import { currentPlanId, readPlanTerm, usagePeriod } from "./term";

/** 예전 요금제 이름으로 저장된 설정은 새 이름으로 읽는다. */
const LEGACY_PLAN_IDS: Record<string, PlanId> = { trial: "free", starter: "starter", pro: "pro", agency: "agency" };

function resolvePlanId(stored: string | null): PlanId {
  if (!stored) return "free";
  const mapped = LEGACY_PLAN_IDS[stored];
  return mapped ?? "free";
}

export interface PlanOverview {
  plans: PlanDefinition[];
  creditPacks: CreditPack[];
  creditRules: string[];
  currentPlan: PlanDefinition;
  usage: {
    month: string;
    /** 사용량을 세는 현재 주기(결제 이용권이면 결제일부터 30일, 아니면 달력 월) */
    periodStart: string;
    periodEnd: string;
    projects: number;
    /** 프로젝트에 포함된 기본 컷을 넘겨 다시 만든 이미지 크레딧 */
    extraCredits: number;
    limit: number;
    remaining: number;
    percent: number;
    outputs: number;
    batchRows: number;
    aiSpentKrw: number;
    /** 관리자·결제로 더한 크레딧 */
    bonus: number;
    /** 무료 체험분을 이미 받은 기기·IP·계정으로 판정되어 무료 1건이 0건인 상태 */
    trialConsumed: boolean;
  };
  /** 무료 체험은 미리보기·편집 전용 — 내보내기·다운로드는 유료(또는 유료 크레딧)에서만 열린다. */
  export: { allowed: boolean; reason: string | null };
  billing: { enabled: boolean; message: string; overagePolicy: string };
  /** 결제로 받은 요금제의 만료 시각. 무료·관리자 지정 요금제는 null(만료 없음). */
  planExpiresAt: string | null;
}

export interface PlanOverviewOptions {
  /** 요청한 기기·IP 가 이미 무료 체험을 썼는지 (라우트에서 판정해 넘긴다) */
  trialConsumed?: boolean;
}

/**
 * 프로젝트 1건에 포함된 기본 컷 4장을 넘겨 다시 만든 이미지의 크레딧.
 * 컷을 다시 만들거나 GIF·썸네일을 새로 만들 때 1장당 1크레딧을 여기에 더한다.
 * (프로젝트 생성 건수와 별개로 세야 고객이 "한 장 더 만들었다"를 정확히 본다)
 *
 * 지난 주기에 쓴 재생성 크레딧이 이번 주기로 넘어오지 않도록 `credit-extra:${ownerKey}:${주기}` 로 나눈다.
 * 주기는 프로젝트 건수와 같다(결제 이용권이면 결제일부터 30일, 아니면 달력 월 YYYY-MM).
 */
export function extraCreditKey(ownerKey: string, period = usageMonth()): string {
  return `credit-extra:${ownerKey}:${period}`;
}

/**
 * 월 구분 없이 쌓던 예전 기록(`credit-extra:${ownerKey}`)이 실제로 쓰인 달.
 * 서비스가 2026-12 에 열렸고 월별 분리도 같은 달에 들어갔으므로, 예전 기록은 전부 이 달 사용분이다.
 * 이 달이 지난 뒤 처음 읽히는 예전 기록은 지난 사용분이므로 새 주기에 얹지 않고 버린다.
 */
export const LEGACY_EXTRA_CREDIT_MONTH = "2026-12";

export function extraCreditsUsed(repos: Repositories, ownerKey: string, now = new Date()): number {
  const period = usagePeriod(repos, ownerKey, now).key;
  const stored = repos.settings.get(extraCreditKey(ownerKey, period));
  if (stored !== null) return Number(stored) || 0;
  const legacy = repos.settings.get(`credit-extra:${ownerKey}`);
  if (legacy === null) return 0;
  if (usageMonth(now) > LEGACY_EXTRA_CREDIT_MONTH) {
    // 지난달 이전에 쓴 재생성분 — 이번 주기 사용량으로 잡으면 회원이 손해를 본다.
    repos.settings.remove(`credit-extra:${ownerKey}`);
    return 0;
  }
  if (period !== LEGACY_EXTRA_CREDIT_MONTH) return 0; // 그 달이 아닌 시점의 조회는 건드리지 않는다
  const value = Number(legacy) || 0;
  repos.settings.set(extraCreditKey(ownerKey, period), String(value));
  repos.settings.remove(`credit-extra:${ownerKey}`);
  return value;
}

export function spendExtraCredit(repos: Repositories, ownerKey: string, amount = 1, now = new Date()): number {
  if (amount <= 0) return extraCreditsUsed(repos, ownerKey, now);
  const next = extraCreditsUsed(repos, ownerKey, now) + amount;
  repos.settings.set(extraCreditKey(ownerKey, usagePeriod(repos, ownerKey, now).key), String(next));
  return next;
}

export function planOverview(
  repos: Repositories,
  ownerKey: string,
  now = new Date(),
  options: PlanOverviewOptions = {},
): PlanOverview {
  const plans = effectivePlans(repos);
  // 결제 이용 기간이 지난 요금제는 여기서 무료로 되돌아간다.
  const planId = resolvePlanId(currentPlanId(repos, ownerKey, now));
  const plan = plans.find((item) => item.id === planId) ?? plans[0];
  const month = usageMonth(now);
  const period = usagePeriod(repos, ownerKey, now);
  const start = period.startIso;
  const term = readPlanTerm(repos, ownerKey);

  // 생성 건수는 지금 남아 있는 프로젝트가 아니라 영속 카운터로 센다(삭제해도 복구되지 않는다).
  const projects = projectsUsedThisMonth(repos, ownerKey, now);
  let outputs = 0;
  for (const project of repos.projects.listByOwner(ownerKey)) {
    if (project.createdAt < start) continue;
    if (project.isSample) continue; // 샘플 체험은 크레딧에서 제외
    outputs += repos.outputs.list(project.id).filter((output) => output.createdAt >= start).length;
  }
  const batchRows = repos.batch
    .listJobs(ownerKey)
    .filter((job) => job.createdAt >= start)
    .reduce((sum, job) => sum + repos.batch.listRows(job.id).filter((row) => row.status === "succeeded").length, 0);

  const extra = extraCreditsUsed(repos, ownerKey, now);
  const used = projects + extra;
  const bonus = Number(repos.settings.get(`credit-bonus:${ownerKey}`) ?? 0) || 0;
  // 기기·IP 에서 이미 썼거나 이 계정으로 이미 1건을 만들었다면 무료 플랜의 기본 1건도 주지 않는다.
  const trialConsumed = options.trialConsumed ?? isTrialConsumed(repos, ownerKey);
  const baseLimit = plan.monthlyProjects;
  const limit = plan.id === "free" && trialConsumed ? 0 : baseLimit;
  const remaining = Math.max(0, limit - used + bonus);
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : used > 0 || trialConsumed ? 100 : 0;
  const exportAllowed = plan.id !== "free" || bonus > 0;
  return {
    plans,
    creditPacks: effectiveCreditPacks(repos),
    creditRules: [...CREDIT_RULES, CREDIT_RULE_NO_ROLLOVER],
    currentPlan: plan,
    usage: {
      month,
      periodStart: period.startIso,
      periodEnd: period.endIso,
      projects: used,
      extraCredits: extra,
      limit,
      remaining,
      percent,
      outputs,
      batchRows,
      // 서비스 전체 원가가 아니라 이 소유자의 사용분만 보여 준다.
      aiSpentKrw: repos.aiRuns.sumByOwnerSince(ownerKey, start),
      bonus,
      trialConsumed,
    },
    export: {
      allowed: exportAllowed,
      reason: exportAllowed
        ? null
        : "무료 체험은 미리보기·편집 전용입니다. 내보내기·다운로드는 유료 요금제(또는 유료 크레딧)에서 열립니다.",
    },
    billing: {
      enabled: false,
      message: "플랜·추가 충전은 카드 결제로 바로 진행됩니다. 결제가 승인되면 크레딧이 반영되고, 자동 결제는 없습니다.",
      overagePolicy: "월 포함 건수를 넘어도 자동 결제하지 않습니다. 충전을 직접 선택할 때만 1건 2,500원 · 10건 19,000원이 적용됩니다.",
    },
    planExpiresAt: term ? term.expiresAt : null,
  };
}
