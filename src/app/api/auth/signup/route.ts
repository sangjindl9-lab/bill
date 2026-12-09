import { LIMITS, clientIp, consume } from "@/lib/security/rateLimit";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, setUserCookie } from "@/lib/auth/cookies";
import { publicUser, signup } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { currentUser } from "@/lib/auth/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().max(120),
  name: z.string().max(40).default(""),
  password: z.string().min(8).max(100),
});

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    consume(LIMITS.signupIp, clientIp(request), "가입 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.", "too_many_signups");
    // 이미 다른 회원으로 로그인된 브라우저라면 그 계정의 작업을 넘겨받지 않는다(계정 간 탈취 방지).
    const alreadySignedIn = currentUser(store, request) !== null;
    const guestOwnerKey = alreadySignedIn ? null : resolveOwnerKey(store, request);
    const user = signup(store, { email: body.email, name: body.name ?? "", password: body.password });
    claimGuestWork(store, guestOwnerKey, user.ownerKey);
    const response = ok({ user: publicUser(user) }, { status: 201 });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    // 회원 세션과 관리자 세션은 섞지 않는다.
    clearAdminCookie(response, request);
    return response;
  } catch (error) {
    return fail(error);
  }
}
