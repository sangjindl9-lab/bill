import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound } from "@/lib/security/errors";
import { getProjectOrThrow, loadBundle, restoreVersion } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; versionId: string }> },
) {
  try {
    const { id, versionId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const version = store.versions.get(project.id, versionId);
    if (!version) throw notFound("버전을 찾지 못했습니다.");
    restoreVersion(store, project, versionId);
    return ok(loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)));
  } catch (error) {
    return fail(error);
  }
}
