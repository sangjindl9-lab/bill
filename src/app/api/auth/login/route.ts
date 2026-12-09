import { LIMITS, clearHits, clientIp, isLimited, recordHit } from "@/lib/security/rateLimit";
import { HttpError } from "@/lib/security/errors";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, setUserCookie } from "@/lib/auth/cookies";
import { login, publicUser } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { currentUser } from "@/lib/auth/cookies";
import { markTrialConsumed, trialSignals, withDeviceCookie } from "@/lib/security/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ email: z.string().max(120), password: z.string().min(1).max(100) });

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    const ip = clientIp(request);
    const emailKey = body.email.trim().toLowerCase().slice(0, 120);
    if (isLimited(LIMITS.userLoginIp, ip) || isLimited(LIMITS.userLoginEmail, emailKey)) {
      throw new HttpError(429, "로그인 시도가 너무 많습니다. 10분 뒤 다시 시도해 주세요.", "too_many_attempts");
    }
    // 이미 다른 회원으로 로그인된 브라우저라면 그 계정의 작업을 넘겨받지 않는다(계정 간 탈취 방지).
    const alreadySignedIn = currentUser(store, request) !== null;
    const guestOwnerKey = alreadySignedIn ? null : resolveOwnerKey(store, request);
    let user;
    try {
      user = login(store, body);
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        recordHit(LIMITS.userLoginIp, ip);
        recordHit(LIMITS.userLoginEmail, emailKey);
      }
      throw error;
    }
    clearHits(LIMITS.userLoginEmail, emailKey);
    // 로그인 전에 게스트로 만든 작업만 회원 계정으로 넘겨 사용량에 반영한다.
    claimGuestWork(store, guestOwnerKey, user.ownerKey);
    const response = ok({ user: publicUser(user) });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    // 회원으로 로그인하면 남아 있던 관리자 세션을 지운다(일반 로그인으로 관리자 화면이 열리지 않게).
    clearAdminCookie(response, request);
    // 로그인할 때도 기기 토큰(ndp_device)을 발급해 두고, 같은 기기·IP 가 이미 무료 체험을 했으면
    // 이 계정의 무료 1건도 0건으로 기록한다(새 브라우저·다른 IP 로 다시 가입하는 우회 차단).
    const signals = withDeviceCookie(response, request, trialSignals(request));
    markTrialConsumed(store, user.ownerKey, signals);
    return response;
  } catch (error) {
    return fail(error);
  }
}
