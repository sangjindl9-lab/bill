import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { teamRoleSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { changeMemberRole } from "@/lib/team/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const actor = readActor(request);
    requirePermission(actor, "manage_team");
    const body = await readJson(request, teamRoleSchema);
    const member = changeMemberRole(repos(), ownerKey, id, body.role, actor);
    const response = ok({ member });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
