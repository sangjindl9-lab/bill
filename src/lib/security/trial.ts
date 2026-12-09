/**
 * 무료 체험 1회 지급 판정 — 기기 토큰 + IP 해시.
 *
 * 같은 브라우저(기기 토큰)나 같은 IP 에서 이미 무료 체험 프로젝트를 만들었다면,
 * 새 이메일로 가입해도 무료 플랜의 기본 1건을 주지 않는다(다계정 어뷰징 차단).
 *
 * - 기기 토큰: `ndp_device` HttpOnly 쿠키(2년). 값은 무작위 ID 이고, 서버에는 해시만 남긴다.
 * - IP: 요청 IP 를 HMAC 해시로만 저장한다. 원문 IP 는 저장하지 않는다.
 * - IP 기록은 공유 회선(사무실·통신사 NAT) 오탐을 줄이기 위해 기간이 지나면 무시한다.
 *   (NDP_TRIAL_IP_WINDOW_DAYS, 기본 30일)
 */
import { createHmac, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { config } from "@/lib/config";
import type { Repositories } from "@/lib/repositories";
import { clientIp } from "./rateLimit";
import { parseCookies } from "./session";

export const DEVICE_COOKIE = "ndp_device";
const DEVICE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export interface TrialSignals {
  deviceId: string | null;
  deviceHash: string | null;
  ipHash: string | null;
}

function hmac(value: string): string {
  return createHmac("sha256", config.authSecret).update(value).digest("hex").slice(0, 32);
}

function ipWindowMs(): number {
  const days = Number(process.env.NDP_TRIAL_IP_WINDOW_DAYS);
  const safe = Number.isFinite(days) && days >= 0 ? days : 30;
  return safe * 24 * 60 * 60 * 1000;
}

export function newDeviceId(): string {
  return randomBytes(18).toString("base64url");
}

export function trialSignals(request: NextRequest | Request): TrialSignals {
  const cookies = parseCookies(request.headers.get("cookie"));
  const raw = cookies[DEVICE_COOKIE];
  const deviceId = raw && DEVICE_PATTERN.test(raw) ? raw : null;
  const ip = clientIp(request);
  return {
    deviceId,
    deviceHash: deviceId ? hmac(`device:${deviceId}`) : null,
    ipHash: ip && ip !== "local" ? hmac(`ip:${ip}`) : null,
  };
}

function deviceKey(hash: string): string {
  return `trial-device:${hash}`;
}

function ipKey(hash: string): string {
  return `trial-ip:${hash}`;
}

/**
 * 계정 자체의 무료 체험 소진 기록.
 * 프로젝트를 지우고 새 브라우저·다른 IP 로 다시 로그인해도 무료 1건을 또 받지 못하게 한다.
 * (예전 키 `trial-consumed:` 도 함께 읽어 기존 계정을 그대로 유지한다)
 */
export const TRIAL_USED_PREFIX = "trial-used:";
const LEGACY_TRIAL_USED_PREFIX = "trial-consumed:";

function ipRecordFresh(value: string, now = Date.now()): boolean {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return true;
  return now - at < ipWindowMs();
}

/** 이 기기·IP 에서 이미 무료 체험을 썼는지 */
export function hasUsedTrial(repos: Repositories, signals: TrialSignals, now = Date.now()): boolean {
  if (signals.deviceHash && repos.settings.get(deviceKey(signals.deviceHash))) return true;
  if (signals.ipHash) {
    const record = repos.settings.get(ipKey(signals.ipHash));
    if (record && ipRecordFresh(record, now)) return true;
  }
  return false;
}

/**
 * 무료 체험 프로젝트를 만들었음을 기록한다. 계정(ownerKey) 기록도 함께 남긴다.
 * 유료 회원(스타터 이상 · 보너스 크레딧 보유)에게는 이 기록을 남기지 않는다 — 같은 사무실 IP 의
 * 다른 무료 신규 가입자가 오탐으로 막히지 않게 하기 위해서다.
 */
export function recordTrialUse(
  repos: Repositories,
  signals: TrialSignals,
  now = new Date(),
  options: { account?: boolean; ownerKey?: string } = {},
): void {
  const at = now.toISOString();
  if (signals.deviceHash) repos.settings.set(deviceKey(signals.deviceHash), at);
  if (signals.ipHash) repos.settings.set(ipKey(signals.ipHash), at);
  if (options.account && options.ownerKey) markAccountTrialUsed(repos, options.ownerKey, now);
}

/** 이 계정은 무료 체험분을 이미 받은 것으로 처리되었는지 */
export function isTrialConsumed(repos: Repositories, ownerKey: string): boolean {
  return Boolean(
    repos.settings.get(`${TRIAL_USED_PREFIX}${ownerKey}`) ??
      repos.settings.get(`${LEGACY_TRIAL_USED_PREFIX}${ownerKey}`),
  );
}

/** 계정 자체에 무료 체험 소진을 영구 기록한다(이미 기록되어 있으면 그대로 둔다). */
export function markAccountTrialUsed(repos: Repositories, ownerKey: string, now = new Date()): boolean {
  if (isTrialConsumed(repos, ownerKey)) return true;
  repos.settings.set(`${TRIAL_USED_PREFIX}${ownerKey}`, now.toISOString());
  return true;
}

/**
 * 가입·로그인 시점에 기기·IP 기록을 보고 계정의 무료 체험분을 소진 처리한다.
 * 이미 다른 기기·IP 로 체험했다면 새 계정의 무료 1건도 주지 않는다.
 */
export function markTrialConsumed(
  repos: Repositories,
  ownerKey: string,
  signals: TrialSignals,
  now = new Date(),
): boolean {
  if (isTrialConsumed(repos, ownerKey)) return true;
  if (!hasUsedTrial(repos, signals, now.getTime())) return false;
  repos.settings.set(`${TRIAL_USED_PREFIX}${ownerKey}`, now.toISOString());
  return true;
}

export function deviceCookieOptions(request?: NextRequest | Request) {
  const forwarded = request?.headers.get("x-forwarded-proto");
  const url = request ? new URL(request.url) : null;
  const secure = forwarded === "https" || url?.protocol === "https:";
  return {
    name: DEVICE_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 365 * 2,
  };
}

/**
 * 기기 토큰이 없으면 새로 발급해 응답 쿠키로 내려 주고,
 * 새 토큰의 해시가 포함된 신호를 돌려준다(같은 요청에서 기록까지 하려면 이 값을 써야 한다).
 */
export function withDeviceCookie(
  response: NextResponse,
  request: NextRequest | Request,
  signals: TrialSignals,
): TrialSignals {
  if (signals.deviceId) return signals;
  const deviceId = newDeviceId();
  response.cookies.set({ ...deviceCookieOptions(request), value: deviceId });
  return {
    ...signals,
    deviceId,
    deviceHash: hmac(`device:${deviceId}`),
  };
}
