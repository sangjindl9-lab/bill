/**
 * 이메일 인증번호 발송·검증 (Resend).
 *
 * - 발신: `MAIL_FROM` (기본 `누구나 상세 페이지 <lee@ieumerp.kr>`).
 * - API 키는 환경변수(RESEND_API_KEY)로만 두고 코드·로그에 남기지 않는다.
 * - 인증번호 6자리, 유효 10분, 다시 받기 60초, 5회 틀리면 폐기.
 * - 저장 값은 HMAC 해시뿐이다(원문 코드는 저장하지 않는다).
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import type { Repositories } from "@/lib/repositories";
import { HttpError } from "@/lib/security/errors";
import { logError } from "@/lib/security/redact";

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_CODE_COOLDOWN_MS = 60 * 1000;
export const EMAIL_CODE_ATTEMPTS = 5;

interface StoredCode {
  hash: string;
  sentAt: number;
  expiresAt: number;
  attempts: number;
}

export function mailConfigured(): boolean {
  return config.resendApiKey.length > 0;
}

export function mailFrom(): string {
  return config.mailFrom;
}

function codeKey(email: string): string {
  return `email-code:${createHmac("sha256", config.authSecret).update(email).digest("hex").slice(0, 32)}`;
}

function digest(email: string, code: string): string {
  return createHmac("sha256", config.authSecret).update(`email-code:${email}:${code}`).digest("hex");
}

function read(repos: Repositories, email: string): StoredCode | null {
  const raw = repos.settings.get(codeKey(email));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCode>;
    if (typeof parsed.hash !== "string") return null;
    return {
      hash: parsed.hash,
      sentAt: Number(parsed.sentAt ?? 0),
      expiresAt: Number(parsed.expiresAt ?? 0),
      attempts: Number(parsed.attempts ?? 0),
    };
  } catch {
    return null;
  }
}

/** 인증번호를 새로 만들고 저장한다. 반환값은 메일로 보낼 원문 코드뿐이다. */
export function issueCode(
  repos: Repositories,
  email: string,
  now = Date.now(),
): { code: string; expiresAt: number } {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = now + EMAIL_CODE_TTL_MS;
  const record: StoredCode = { hash: digest(email, code), sentAt: now, expiresAt, attempts: 0 };
  repos.settings.set(codeKey(email), JSON.stringify(record));
  return { code, expiresAt };
}

/** 다시 받기까지 남은 시간(ms) */
export function cooldownRemaining(repos: Repositories, email: string, now = Date.now()): number {
  const record = read(repos, email);
  if (!record) return 0;
  return Math.max(0, EMAIL_CODE_COOLDOWN_MS - (now - record.sentAt));
}

/** 인증번호를 확인하고, 맞으면 즉시 폐기한다. */
export function verifyCode(repos: Repositories, email: string, code: string, now = Date.now()): boolean {
  const record = read(repos, email);
  if (!record) return false;
  if (now > record.expiresAt || record.attempts >= EMAIL_CODE_ATTEMPTS) {
    repos.settings.remove(codeKey(email));
    return false;
  }
  const expected = Buffer.from(record.hash, "hex");
  const actual = Buffer.from(digest(email, code.trim()), "hex");
  const ok = expected.length === actual.length && timingSafeEqual(expected, actual);
  if (!ok) {
    repos.settings.set(codeKey(email), JSON.stringify({ ...record, attempts: record.attempts + 1 }));
    return false;
  }
  repos.settings.remove(codeKey(email));
  return true;
}

function htmlFor(code: string): string {
  return `<!doctype html><html lang="ko"><body style="margin:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;color:#0f172a">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
      <p style="margin:0 0 6px;font-size:13px;color:#2563eb;font-weight:700">누구나 상세 페이지</p>
      <h1 style="margin:0 0 12px;font-size:20px">이메일 인증번호</h1>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569">
        아래 6자리 인증번호를 회원가입 화면에 입력해 주세요. 인증번호는 10분 동안만 유효합니다.
      </p>
      <p style="margin:0 0 20px;font-size:32px;letter-spacing:8px;font-weight:800;color:#1d4ed8">${code}</p>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8">
        본인이 요청하지 않았다면 이 메일을 무시하셔도 됩니다. 인증번호는 누구에게도 알려 주지 마세요.
      </p>
    </div>
  </div>
</body></html>`;
}

/** Resend 로 인증번호 메일을 보낸다. 실패하면 사용자에게 보여 줄 한국어 오류로 바꾼다. */
export async function sendVerificationEmail(email: string, code: string): Promise<void> {
  if (!mailConfigured()) {
    throw new HttpError(
      503,
      "이메일 발송 설정이 아직 없어 인증번호를 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.",
      "mail_not_configured",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.resendApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: config.mailFrom,
        to: [email],
        subject: `[누구나 상세 페이지] 이메일 인증번호 ${code}`,
        text: `누구나 상세 페이지 이메일 인증번호는 ${code} 입니다. 10분 안에 입력해 주세요. 본인이 요청하지 않았다면 무시하셔도 됩니다.`,
        html: htmlFor(code),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const status = response.status;
      // 응답 본문에는 발신자·키 관련 정보가 있을 수 있어 상태 코드만 남긴다.
      logError("mail_send_failed", new Error(`resend_http_${status}`), { status });
      throw new HttpError(
        502,
        "인증번호 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
        "mail_send_failed",
      );
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logError("mail_send_failed", error);
    throw new HttpError(
      502,
      "인증번호 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
      "mail_send_failed",
    );
  } finally {
    clearTimeout(timer);
  }
}
