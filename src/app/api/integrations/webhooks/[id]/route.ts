import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { unauthorized } from "@/lib/security/errors";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const actor = readActor(request);
    requirePermission(actor, "manage_settings");
    const store = repos();
    const webhook = store.webhooks.get(id);
    if (!webhook || webhook.ownerKey !== ownerKey) return ok({ deleted: false });
    store.webhooks.remove(id);
    return ok({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
