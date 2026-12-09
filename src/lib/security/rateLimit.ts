import type { NextRequest } from "next/server";
import { HttpError } from "./errors";

/**
 * 프로세스 메모리 기반 요청 제한.
 * - 로그인 무차별 대입, 손님 반복 생성, AI 텍스트 호출 남용을 막는다.
 * - 키가 무한정 쌓이지 않도록 주기적으로 만료 항목을 지운다.
 */
interface Entry {
  count: number;
  firstAt: number;
}

const buckets = new Map<string, Map<string, Entry>>();
let lastSweep = 0;

function bucket(name: string): Map<string, Entry> {
  let found = buckets.get(name);
  if (!found) {
    found = new Map();
    buckets.set(name, found);
  }
  return found;
}

function sweep(now: number, windowMs: number): void {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const entries of buckets.values()) {
    for (const [key, entry] of entries) {
      if (now - entry.firstAt > Math.max(windowMs, 24 * 60 * 60 * 1000)) entries.delete(key);
    }
    // 위조한 키로 메모리를 채우는 시도를 막는다.
    if (entries.size > 50_000) entries.clear();
  }
}

/**
 * 클라이언트 IP.
 * X-Forwarded-For 의 첫 값은 요청자가 마음대로 넣을 수 있으므로 쓰지 않는다.
 * 프록시(Railway 엣지)가 넣는 X-Real-IP 를 우선하고, 없으면 X-Forwarded-For 의 마지막 값을 쓴다.
 */
export function clientIp(request: NextRequest | Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "local";
}

export interface LimitRule {
  name: string;
  max: number;
  windowMs: number;
}

export function isLimited(rule: LimitRule, key: string, now = Date.now()): boolean {
  const entries = bucket(rule.name);
  const entry = entries.get(key);
  if (!entry) return false;
  if (now - entry.firstAt > rule.windowMs) {
    entries.delete(key);
    return false;
  }
  return entry.count >= rule.max;
}

export function recordHit(rule: LimitRule, key: string, now = Date.now()): void {
  sweep(now, rule.windowMs);
  const entries = bucket(rule.name);
  const entry = entries.get(key);
  if (!entry || now - entry.firstAt > rule.windowMs) {
    entries.set(key, { count: 1, firstAt: now });
    return;
  }
  entry.count += 1;
}

export function clearHits(rule: LimitRule, key: string): void {
  bucket(rule.name).delete(key);
}

/** 한도를 넘으면 429, 아니면 1회 기록한다. */
export function consume(rule: LimitRule, key: string, message: string, code = "rate_limited"): void {
  if (isLimited(rule, key)) throw new HttpError(429, message, code);
  recordHit(rule, key);
}

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback;
}

export const LIMITS = {
  /** 관리자 로그인 실패: IP 당 10분 10회 */
  adminLogin: { name: "admin-login", max: 10, windowMs: 10 * 60 * 1000 },
  /** 회원 로그인 실패: IP 당 10분 20회, 이메일 당 10분 10회 */
  userLoginIp: { name: "user-login-ip", max: 20, windowMs: 10 * 60 * 1000 },
  userLoginEmail: { name: "user-login-email", max: 10, windowMs: 10 * 60 * 1000 },
  /** 회원가입: IP 당 1시간 10회 */
  signupIp: { name: "signup-ip", max: envInt("NDP_SIGNUP_HOURLY_IP_LIMIT", 10), windowMs: 60 * 60 * 1000 },
  /** 이메일 인증번호 발송: IP 당 1시간 20회 (같은 메일은 60초 쿨다운) */
  emailCodeIp: { name: "email-code-ip", max: envInt("NDP_EMAIL_CODE_HOURLY_IP_LIMIT", 20), windowMs: 60 * 60 * 1000 },
  /** 손님 프로젝트 생성: IP 당 하루 N회 (쿠키를 지워 무료 건수를 되풀이해 받는 것을 막는다) */
  guestCreateIp: { name: "guest-create-ip", max: envInt("NDP_GUEST_DAILY_IP_LIMIT", 5), windowMs: 24 * 60 * 60 * 1000 },
  /** AI 명령·대화 수정·색감 추출의 외부 호출: 소유자 당 10분 30회 */
  aiText: { name: "ai-text", max: envInt("NDP_AI_TEXT_10MIN_LIMIT", 30), windowMs: 10 * 60 * 1000 },
} satisfies Record<string, LimitRule>;

/**
 * 로그인하지 않은 방문자의 프로젝트·샘플 생성을 IP 기준으로 제한한다.
 * 쿠키를 지워 "무료 1건"을 되풀이해 받는 것을 막는다. 프록시 헤더가 없는 로컬·테스트 환경은 건너뛴다.
 */
export function consumeGuestCreate(request: NextRequest | Request): void {
  const ip = clientIp(request);
  if (ip === "local") return;
  consume(
    LIMITS.guestCreateIp,
    ip,
    "오늘 로그인 없이 만들 수 있는 횟수를 모두 사용했습니다. 로그인하면 계속 만들 수 있습니다.",
    "guest_daily_limit",
  );
}
