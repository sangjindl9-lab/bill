import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { aiBlockEditRequestSchema } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { runBlockEdit } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; blockId: string }> },
) {
  try {
    const { id, blockId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const block = store.blocks.get(project.id, blockId);
    if (!block) throw notFound("블록을 찾지 못했습니다.");

    const body = await readJson(request, aiBlockEditRequestSchema);
    if (body.blockId !== blockId) throw notFound("요청한 블록과 경로의 블록이 다릅니다.");

    const facts = store.facts.list(project.id);
    const result = await runBlockEdit(store, project, block, facts, body.instruction, {
      idempotencyKey: body.idempotencyKey,
      maxCostKrw: body.maxCostKrw,
    });

    return ok({
      proposal: result.proposal,
      deduped: result.deduped,
      run: {
        id: result.run.id,
        provider: result.run.provider,
        status: result.run.status,
        chargedKrw: result.run.chargedKrw,
      },
    });
  } catch (error) {
    return fail(error);
  }
}
