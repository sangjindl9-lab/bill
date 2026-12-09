import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie, ownerForWrite } from "@/lib/api";
import { repos } from "@/lib/repos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerForWrite(repos(), request);
    const store = repos();
    const logs = store.approvals.listByOwner(ownerKey, 100);
    const projects = store.projects.listByOwner(ownerKey);
    const byId = new Map(projects.map((project) => [project.id, project]));
    const response = ok({
      logs: logs.map((log) => ({
        ...log,
        projectTitle: log.projectId ? byId.get(log.projectId)?.title ?? "(삭제된 프로젝트)" : null,
      })),
    });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
