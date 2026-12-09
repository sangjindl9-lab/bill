import { CREDIT_RULE_NO_ROLLOVER, CREDIT_RULES, type CreditPack, type PlanDefinition, type PlanId } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";
import { effectiveCreditPacks, effectivePlans, readAiOps } from "@/lib/services/opsService";
import { isTrialConsumed } from "@/lib/security/trial";
import { projectsUsedThisMonth, usageMonth } from "./usage";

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
 * 지난달에 쓴 재생성 크레딧이 이번 달로 넘어오지 않도록 `credit-extra:${ownerKey}:${YYYY-MM}` 로 월별로 나눈다.
 */
export function extraCreditKey(ownerKey: string, month = usageMonth()): string {
  return `credit-extra:${ownerKey}:${month}`;
}

export function extraCreditsUsed(repos: Repositories, ownerKey: string, now = new Date()): number {
  const month = usageMonth(now);
  const monthly = repos.settings.get(extraCreditKey(ownerKey, month));
  if (monthly !== null) return Number(monthly) || 0;
  // 월 구분이 없던 시절의 기록은 그 달(현재 달) 사용분으로 옮겨 한 번만 반영한다.
  const legacy = repos.settings.get(`credit-extra:${ownerKey}`);
  if (legacy === null) return 0;
  const value = Number(legacy) || 0;
  repos.settings.set(extraCreditKey(ownerKey, month), String(value));
  repos.settings.remove(`credit-extra:${ownerKey}`);
  return value;
}

export function spendExtraCredit(repos: Repositories, ownerKey: string, amount = 1, now = new Date()): number {
  if (amount <= 0) return extraCreditsUsed(repos, ownerKey, now);
  const next = extraCreditsUsed(repos, ownerKey, now) + amount;
  repos.settings.set(extraCreditKey(ownerKey, usageMonth(now)), String(next));
  return next;
}

export function planOverview(
  repos: Repositories,
  ownerKey: string,
  now = new Date(),
  options: PlanOverviewOptions = {},
): PlanOverview {
  const plans = effectivePlans(repos);
  const planId = resolvePlanId(repos.settings.get(`plan:${ownerKey}`));
  const plan = plans.find((item) => item.id === planId) ?? plans[0];
  const month = usageMonth(now);
  const start = `${month}-01T00:00:00.000Z`;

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
      message: "결제(PG)는 아직 연동하지 않았습니다. 플랜 변경·충전은 실제 결제 없이 화면 안내로만 동작합니다.",
      overagePolicy: "월 포함 건수를 넘어도 자동 결제하지 않습니다. 충전을 직접 선택할 때만 1건 2,500원 · 10건 19,000원이 적용됩니다.",
    },
  };
}
