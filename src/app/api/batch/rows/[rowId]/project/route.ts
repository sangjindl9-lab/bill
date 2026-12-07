import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { unauthorized } from "@/lib/security/errors";
import { projectBundleForRow } from "@/lib/batch/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ rowId: string }> }) {
  try {
    const { rowId } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    return ok(projectBundleForRow(repos(), ownerKey, rowId));
  } catch (error) {
    return fail(error);
  }
}
