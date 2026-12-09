import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

/**
 * 회원 비밀번호와 세션 토큰.
 * - 비밀번호: scrypt + 사용자별 salt. 평문은 저장하지 않는다.
 * - 세션: HMAC 서명 토큰(`sub.exp.sig`)을 httpOnly 쿠키로 내려 준다.
 */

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

export function createToken(subject: string, ttlSeconds: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const payload = `${subject}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function readToken(token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [subject, expRaw, signature] = parts;
  if (sign(`${subject}.${expRaw}`) !== signature) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp * 1000 < now) return null;
  return subject;
}

export const USER_TOKEN_TTL = 60 * 60 * 24 * 30;
export const ADMIN_TOKEN_TTL = 60 * 60 * 12;
