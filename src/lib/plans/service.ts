import { CREDIT_RULES, type CreditPack, type PlanDefinition, type PlanId } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";
import { effectiveCreditPacks, effectivePlans, readAiOps, readOpsSettings } from "@/lib/services/opsService";

/** 예전 요금제 이름으로 저장된 설정은 새 이름으로 읽는다. */
const LEGACY_PLAN_IDS: Record<string, PlanId> = { trial: "free", starter: "starter", pro: "pro", agency: "agency" };

function resolvePlanId(stored: string | null): PlanId {
  if (!stored) return "free";
  const mapped = LEGACY_PLAN_IDS[stored];
  return mapped ?? "free";
}

function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export interface PlanOverview {
  plans: PlanDefinition[];
  creditPacks: CreditPack[];
  creditRules: string[];
  currentPlan: PlanDefinition;
  usage: {
    month: string;
    projects: number;
    limit: number;
    remaining: number;
    percent: number;
    outputs: number;
    batchRows: number;
    aiSpentKrw: number;
    /** 관리자·결제로 더한 크레딧 */
    bonus: number;
  };
  billing: { enabled: boolean; message: string; overagePolicy: string };
}

export function planOverview(repos: Repositories, ownerKey: string, now = new Date()): PlanOverview {
  const plans = effectivePlans(repos);
  const ops = readOpsSettings(repos);
  const planId = resolvePlanId(repos.settings.get(`plan:${ownerKey}`));
  const plan = plans.find((item) => item.id === planId) ?? plans[0];
  const start = monthStart(now);
  const month = start.slice(0, 7);

  let projects = 0;
  let outputs = 0;
  for (const project of repos.projects.listByOwner(ownerKey)) {
    if (project.createdAt < start) continue;
    projects += 1;
    outputs += repos.outputs.list(project.id).filter((output) => output.createdAt >= start).length;
  }
  const batchRows = repos.batch
    .listJobs(ownerKey)
    .filter((job) => job.createdAt >= start)
    .reduce((sum, job) => sum + repos.batch.listRows(job.id).filter((row) => row.status === "succeeded").length, 0);

  const used = projects;
  const limit = Math.max(1, plan.monthlyProjects);
  const bonus = Number(repos.settings.get(`credit-bonus:${ownerKey}`) ?? 0) || 0;
  return {
    plans,
    creditPacks: effectiveCreditPacks(repos),
    creditRules: ops.creditRollover ? CREDIT_RULES : CREDIT_RULES.filter((rule) => !rule.includes("이월")),
    currentPlan: plan,
    usage: {
      month,
      projects: used,
      limit: plan.monthlyProjects,
      remaining: Math.max(0, plan.monthlyProjects - used + bonus),
      percent: Math.min(100, Math.round((used / limit) * 100)),
      outputs,
      batchRows,
      aiSpentKrw: repos.budget.sumForMonth(month),
      bonus,
    },
    billing: {
      enabled: false,
      message: "결제(PG)는 아직 연동하지 않았습니다. 플랜 변경·충전은 실제 결제 없이 화면 안내로만 동작합니다.",
      overagePolicy: "월 포함 건수를 넘어도 자동 결제하지 않습니다. 충전을 직접 선택할 때만 1건 2,500원 · 10건 19,000원이 적용됩니다.",
    },
  };
}
