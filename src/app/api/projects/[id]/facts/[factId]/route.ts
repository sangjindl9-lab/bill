import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { factUpdateSchema } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle, updateFact } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; factId: string }> },
) {
  try {
    const { id, factId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, factUpdateSchema);
    const result = updateFact(store, project, factId, body);
    return ok({
      fact: result.fact,
      recheckedBlocks: result.recheckedBlocks,
      bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)),
    });
  } catch (error) {
    return fail(error);
  }
}
