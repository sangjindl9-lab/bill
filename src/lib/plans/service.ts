import { PLANS, type PlanDefinition, type PlanId } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";

function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export interface PlanOverview {
  plans: PlanDefinition[];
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
  };
  billing: { enabled: boolean; message: string; overagePolicy: string };
}

export function planOverview(repos: Repositories, ownerKey: string, now = new Date()): PlanOverview {
  const planId = (repos.settings.get(`plan:${ownerKey}`) ?? "trial") as PlanId;
  const plan = PLANS.find((item) => item.id === planId) ?? PLANS[0];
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
  return {
    plans: PLANS,
    currentPlan: plan,
    usage: {
      month,
      projects: used,
      limit: plan.monthlyProjects,
      remaining: Math.max(0, plan.monthlyProjects - used),
      percent: Math.min(100, Math.round((used / plan.monthlyProjects) * 100)),
      outputs,
      batchRows,
      aiSpentKrw: repos.budget.sumForMonth(month),
    },
    billing: {
      enabled: false,
      message: "결제(PG)는 연동하지 않았습니다. 플랜 변경·초과 결제는 일어나지 않습니다.",
      overagePolicy: "포함 건수를 넘어도 자동 결제하지 않고 새 프로젝트 생성을 안내합니다.",
    },
  };
}
