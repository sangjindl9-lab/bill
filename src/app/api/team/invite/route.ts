import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { teamInviteSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { listTeam, inviteMember } from "@/lib/team/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const actor = readActor(request);
    requirePermission(actor, "manage_team");
    const body = await readJson(request, teamInviteSchema);
    const member = inviteMember(repos(), ownerKey, body);
    const response = ok(
      {
        member,
        members: listTeam(repos(), ownerKey),
        note: "이메일은 실제로 발송하지 않았습니다. 명단에 초대 상태로 기록했습니다.",
      },
      { status: 201 },
    );
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
