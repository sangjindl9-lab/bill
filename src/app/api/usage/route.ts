import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { usageSummary } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const store = repos();
    const projectId = request.nextUrl.searchParams.get("projectId");
    if (projectId) {
      const project = getProjectOrThrow(store, projectId, readOwner(request));
      return ok(usageSummary(store, project.id));
    }
    return ok(usageSummary(store));
  } catch (error) {
    return fail(error);
  }
}
