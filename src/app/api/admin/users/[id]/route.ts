import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { updateMember } from "@/lib/services/authService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  planId: z.string().max(20).optional(),
  creditDelta: z.number().int().min(-1000).max(1000).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    requireAdmin(request);
    const { id } = await ctx.params;
    const patch = await readJson(request, schema);
    const member = updateMember(repos(), id, patch);
    return ok({ member });
  } catch (error) {
    return fail(error);
  }
}
