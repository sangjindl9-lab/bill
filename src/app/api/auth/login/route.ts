import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, setUserCookie } from "@/lib/auth/cookies";
import { login, publicUser } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { readOwner } from "@/lib/security/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ email: z.string().max(120), password: z.string().min(1).max(100) });

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    const guestOwnerKey = readOwner(request);
    const user = login(store, body);
    // 로그인 전에 게스트로 만든 작업을 회원 계정으로 넘겨 사용량에 반영한다.
    claimGuestWork(store, guestOwnerKey, user.ownerKey);
    const response = ok({ user: publicUser(user) });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    // 회원으로 로그인하면 남아 있던 관리자 세션을 지운다(일반 로그인으로 관리자 화면이 열리지 않게).
    clearAdminCookie(response, request);
    return response;
  } catch (error) {
    return fail(error);
  }
}
