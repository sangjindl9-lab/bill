import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { rollbackPublish } from "@/lib/publish/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; historyId: string }> },
) {
  try {
    const { id, historyId } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "rollback");
    const project = getProjectOrThrow(store, id, readOwner(request));
    const history = rollbackPublish(store, project, actor, historyId);
    const updated = getProjectOrThrow(store, id, project.ownerKey);
    return ok({ history, bundle: loadBundle(store, updated) });
  } catch (error) {
    return fail(error);
  }
}
