import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { aiDraftRequestSchema } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { runDraft } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, aiDraftRequestSchema);

    const photos = store.photos.list(project.id);
    const facts = store.facts.list(project.id);
    const brandKit = project.brandKitId ? store.brandKits.get(project.brandKitId) : null;

    const result = await runDraft(store, project, photos, facts, brandKit, {
      idempotencyKey: body.idempotencyKey,
      maxCostKrw: body.maxCostKrw,
      scope: body.scope,
    });

    return ok({
      blocks: result.blocks,
      deduped: result.deduped,
      run: {
        id: result.run.id,
        provider: result.run.provider,
        status: result.run.status,
        estimatedKrw: result.run.estimatedKrw,
        chargedKrw: result.run.chargedKrw,
      },
    });
  } catch (error) {
    return fail(error);
  }
}
