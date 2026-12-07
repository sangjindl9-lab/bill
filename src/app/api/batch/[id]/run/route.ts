import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { unauthorized } from "@/lib/security/errors";
import { runBatchRows } from "@/lib/batch/service";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const schema = z.object({
  rowIds: z.array(z.string()).max(200).nullable().optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const actor = readActor(request);
    requirePermission(actor, "batch_run");
    const body = await readJson(request, schema);
    const result = await runBatchRows(repos(), ownerKey, id, body.rowIds ?? null);
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
