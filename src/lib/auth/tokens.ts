import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

/**
 * 회원 비밀번호와 세션 토큰.
 * - 비밀번호: scrypt + 사용자별 salt. 평문은 저장하지 않는다.
 * - 세션: HMAC 서명 토큰을 httpOnly 쿠키로 내려 준다.
 * - 토큰에는 용도(purpose)를 함께 서명한다. 회원 토큰(user)은 관리자(user 아님)로
 *   통과하지 못하고, 관리자 토큰(admin)도 회원 세션으로 인정되지 않는다.
 */

export type TokenPurpose = "user" | "admin";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hash] = parts;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

function sign(payload: string): string {
  return createHmac("sha256", config.authSecret).update(payload).digest("base64url");
}

function sameSignature(expected: string, actual: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * `용도.대상.만료.서명` 형식(회원 토큰은 기존 `대상.만료.서명` 형식도 읽는다).
 * 관리자 토큰은 반드시 용도가 붙은 형식이어야 한다.
 */
export function createToken(subject: string, ttlSeconds: number, now = Date.now(), purpose: TokenPurpose = "user"): string {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const payload = purpose === "user" ? `${subject}.${exp}` : `${purpose}.${subject}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function readToken(token: string | undefined, now = Date.now(), purpose: TokenPurpose = "user"): string | null {
  if (!token) return null;
  const parts = token.split(".");

  if (parts.length === 3) {
    // 레거시 회원 토큰만 허용한다. 관리자 세션은 용도 표시가 없는 토큰을 받지 않는다.
    if (purpose !== "user") return null;
    const [subject, expRaw, signature] = parts;
    if (!subject || !sameSignature(sign(`${subject}.${expRaw}`), signature)) return null;
    const exp = Number(expRaw);
    if (!Number.isFinite(exp) || exp * 1000 < now) return null;
    return subject;
  }

  if (parts.length !== 4) return null;
  const [tokenPurpose, subject, expRaw, signature] = parts;
  if (tokenPurpose !== purpose || !subject) return null;
  if (!sameSignature(sign(`${tokenPurpose}.${subject}.${expRaw}`), signature)) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp * 1000 < now) return null;
  return subject;
}

export const USER_TOKEN_TTL = 60 * 60 * 24 * 30;
export const ADMIN_TOKEN_TTL = 60 * 60 * 12;
