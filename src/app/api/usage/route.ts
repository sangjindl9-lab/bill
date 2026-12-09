import type { NextRequest } from "next/server";
import { fail, ok, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { usageSummary } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 내 AI 사용 내역. 프로젝트를 지정하면 그 프로젝트의 실행만,
 * 지정하지 않으면 내 프로젝트들의 실행만 돌려준다.
 * (전체 사용자 사용량·예산은 관리자 화면에서만 본다)
 */
export async function GET(request: NextRequest) {
  try {
    const store = repos();
    const ownerKey = resolveOwnerKey(store, request);
    if (!ownerKey) {
      return ok({ month: new Date().toISOString().slice(0, 7), monthlyBudgetKrw: null, spentKrw: null, reservations: [], runs: [] });
    }

    const projectId = request.nextUrl.searchParams.get("projectId");
    if (projectId) {
      const project = getProjectOrThrow(store, projectId, ownerKey);
      return ok(usageSummary(store, project.id));
    }

    const myProjects = store.projects.listByOwner(ownerKey);
    const runs = myProjects.flatMap((project) =>
      usageSummary(store, project.id).runs.map((run) => ({ ...run, projectId: project.id })),
    );
    runs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return ok({
      month: new Date().toISOString().slice(0, 7),
      // 예산·원가는 운영 정보이므로 고객 화면에는 내지 않는다.
      monthlyBudgetKrw: null,
      spentKrw: null,
      reservations: [],
      runs: runs.slice(0, 50),
    });
  } catch (error) {
    return fail(error);
  }
}
