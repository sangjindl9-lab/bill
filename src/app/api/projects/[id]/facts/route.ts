import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { factInputSchema } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { addFact, getProjectOrThrow, loadBundle } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, factInputSchema);
    const fact = addFact(store, project, body);
    return ok({ fact, bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)) }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
