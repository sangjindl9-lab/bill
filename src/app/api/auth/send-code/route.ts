import type { NextRequest } from "next/server";
import { z } from "zod";
import { LIMITS, clientIp, consume } from "@/lib/security/rateLimit";
import { fail, ok, readJson } from "@/lib/api";
import { badRequest, HttpError } from "@/lib/security/errors";
import { repos } from "@/lib/repos";
import { assertSignupEmailAllowed } from "@/lib/services/authService";
import { isEmailFormatOk, normalizeEmail } from "@/lib/security/emailGuard";
import {
  EMAIL_CODE_COOLDOWN_MS,
  EMAIL_CODE_TTL_MS,
  cooldownRemaining,
  issueCode,
  mailConfigured,
  mailFrom,
  sendVerificationEmail,
} from "@/lib/mail/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ email: z.string().max(120) });

/** 회원가입 화면이 인증번호 입력을 보여 줄지 판단한다. */
export async function GET() {
  return ok({
    required: mailConfigured(),
    from: mailConfigured() ? mailFrom() : null,
    cooldownSec: Math.round(EMAIL_CODE_COOLDOWN_MS / 1000),
    ttlSec: Math.round(EMAIL_CODE_TTL_MS / 1000),
  });
}

/** 인증번호 6자리를 만들어 메일로 보낸다. (유효 10분 · 다시 받기 60초) */
export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    consume(
      LIMITS.emailCodeIp,
      clientIp(request),
      "인증번호 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
      "too_many_code_requests",
    );

    const email = normalizeEmail(body.email);
    if (!isEmailFormatOk(email)) throw badRequest("이메일 형식을 확인해 주세요.", "invalid_email");
    if (store.users.findByEmail(email)) throw badRequest("이미 가입된 이메일입니다.", "email_taken");
    assertSignupEmailAllowed(store, email);

    if (!mailConfigured()) {
      throw new HttpError(
        503,
        "이메일 인증 발송 설정이 아직 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.",
        "mail_not_configured",
      );
    }

    const wait = cooldownRemaining(store, email);
    if (wait > 0) {
      throw new HttpError(
        429,
        `인증번호는 ${Math.ceil(wait / 1000)}초 후에 다시 받을 수 있습니다.`,
        "code_cooldown",
      );
    }

    const { code } = issueCode(store, email);
    await sendVerificationEmail(email, code);

    return ok({
      sent: true,
      from: mailFrom(),
      expiresInSec: Math.round(EMAIL_CODE_TTL_MS / 1000),
      cooldownSec: Math.round(EMAIL_CODE_COOLDOWN_MS / 1000),
    });
  } catch (error) {
    return fail(error);
  }
}
