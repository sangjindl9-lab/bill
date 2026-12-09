import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie, ownerForWrite } from "@/lib/api";
import { repos } from "@/lib/repos";
import { listTeam } from "@/lib/team/service";
import { readActor } from "@/lib/team/permissions";
import { TEAM_ROLE_LABEL, TEAM_ROLES } from "@/lib/domain/phase23";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerForWrite(repos(), request);
    const store = repos();
    const members = listTeam(store, ownerKey);
    const actor = readActor(request);
    const response = ok({
      members,
      actor,
      roles: TEAM_ROLES.map((role) => ({ id: role, label: TEAM_ROLE_LABEL[role] })),
      permissions: {
        worker: ["편집", "검수 요청", "일괄 실행", "출력"],
        reviewer: ["편집", "검수 요청", "승인·반려", "검수 의견", "게시·복원", "출력"],
        admin: ["모든 권한", "팀 관리", "설정 관리"],
      },
      note: "로그인 계정 없이 쓰는 로컬 제품입니다. 역할 전환은 검증용 세션 전환이며, 실제 팀 초대는 이메일 발송 없이 명단에만 기록됩니다.",
    });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
