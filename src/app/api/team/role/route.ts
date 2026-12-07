import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { TEAM_ROLES } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { ACTOR_COOKIE, ROLE_COOKIE, readActor } from "@/lib/team/permissions";
import { listTeam } from "@/lib/team/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  role: z.enum(TEAM_ROLES),
  name: z.string().min(1).max(60).optional(),
});

/**
 * 검증용 로컬 세션 역할 전환.
 * 로그인 계정이 없는 제품이라 브라우저 세션에 역할·이름을 기록해 작업자/검수자 화면을 실제로 확인할 수 있게 한다.
 */
export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const body = await readJson(request, schema);
    const name = body.name?.trim() || (body.role === "worker" ? "작업자" : body.role === "reviewer" ? "검수자" : "관리자");
    const response = ok({ actor: { ...readActor(request), role: body.role, name, owner: false }, members: listTeam(repos(), ownerKey) });
    response.cookies.set({ name: ROLE_COOKIE, value: body.role, httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
    // 한국어 이름은 쿠키에서 이중 인코딩될 수 있어 저장하지 않고 역할 기본 이름을 쓴다.
    response.cookies.set({ name: ACTOR_COOKIE, value: "", path: "/", maxAge: 0 });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const response = ok({ actor: { role: "admin", name: "관리자", owner: true } });
    response.cookies.set({ name: ROLE_COOKIE, value: "", path: "/", maxAge: 0 });
    response.cookies.set({ name: ACTOR_COOKIE, value: "", path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    return fail(error);
  }
}
