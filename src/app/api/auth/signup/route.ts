import { LIMITS, clientIp, consume } from "@/lib/security/rateLimit";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest } from "@/lib/security/errors";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, setUserCookie } from "@/lib/auth/cookies";
import { assertSignupEmailAllowed, publicUser, signup } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { currentUser } from "@/lib/auth/cookies";
import { normalizeEmail } from "@/lib/security/emailGuard";
import { mailConfigured, verifyCode } from "@/lib/mail/service";
import { markTrialConsumed, trialSignals, withDeviceCookie } from "@/lib/security/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().max(120),
  name: z.string().max(40).default(""),
  password: z.string().min(8).max(100),
  /** 이메일 인증번호 6자리 — 메일 발송이 설정된 환경에서는 필수 */
  code: z.string().max(10).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    consume(LIMITS.signupIp, clientIp(request), "가입 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.", "too_many_signups");

    const email = normalizeEmail(body.email);
    if (store.users.findByEmail(email)) {
      throw badRequest("이미 가입된 이메일입니다.", "email_taken");
    }
    // 일회용 메일·점/플러스 변형 주소는 인증번호를 보내기 전에 거부한다.
    assertSignupEmailAllowed(store, email);

    if (mailConfigured()) {
      const code = (body.code ?? "").trim();
      if (!/^\d{6}$/.test(code)) {
        throw badRequest("이메일로 받은 인증번호 6자리를 입력해 주세요.", "email_code_required");
      }
      if (!verifyCode(store, email, code)) {
        throw badRequest(
          "인증번호가 맞지 않거나 만료되었습니다. 인증번호를 다시 받아 주세요.",
          "email_code_invalid",
        );
      }
    }

    // 이미 다른 회원으로 로그인된 브라우저라면 그 계정의 작업을 넘겨받지 않는다(계정 간 탈취 방지).
    const alreadySignedIn = currentUser(store, request) !== null;
    const guestOwnerKey = alreadySignedIn ? null : resolveOwnerKey(store, request);
    const user = signup(store, { email, name: body.name ?? "", password: body.password });
    if (mailConfigured()) {
      store.settings.set(`email-verified:${user.id}`, new Date().toISOString());
    }
    claimGuestWork(store, guestOwnerKey, user.ownerKey);

    const response = ok({ user: publicUser(user) }, { status: 201 });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    // 회원 세션과 관리자 세션은 섞지 않는다.
    clearAdminCookie(response, request);
    // 같은 기기·IP 에서 이미 무료 체험을 썼다면 이 계정의 무료 1건도 주지 않는다.
    const signals = withDeviceCookie(response, request, trialSignals(request));
    markTrialConsumed(store, user.ownerKey, signals);
    return response;
  } catch (error) {
    return fail(error);
  }
}
