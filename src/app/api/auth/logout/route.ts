import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { clearAuthCookies, resetOwnerCookie } from "@/lib/auth/cookies";
import { newOwnerKey } from "@/lib/security/session";
import { ownerCookieOptions } from "@/lib/security/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const response = ok({ loggedOut: true });
    clearAuthCookies(response, request);
    resetOwnerCookie(response, request);
    // 로그아웃 후에는 새 게스트 소유자로 시작해 이전 회원의 프로젝트가 보이지 않게 한다.
    response.cookies.set({ ...ownerCookieOptions(request), value: newOwnerKey() });
    return response;
  } catch (error) {
    return fail(error);
  }
}
