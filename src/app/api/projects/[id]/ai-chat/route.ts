import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { runChatEdit } from "@/lib/ai/chatEdit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  instruction: z.string().min(2).max(400),
  targetBlockId: z.string().max(80).nullable().optional(),
  idempotencyKey: z.string().min(6).max(120).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = readOwner(request);
    const project = getProjectOrThrow(store, id, owner);
    const body = await readJson(request, schema);
    const blocks = store.blocks.list(project.id);
    const facts = store.facts.list(project.id);

    const result = await runChatEdit(store, project, blocks, facts, body.instruction, body.targetBlockId ?? null);

    return ok({
      message: result.message,
      changes: result.changes,
      provider: result.provider,
      model: result.model,
      costKrw: result.costKrw,
      bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
    });
  } catch (error) {
    return fail(error);
  }
}
