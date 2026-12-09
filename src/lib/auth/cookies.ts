import type { NextRequest } from "next/server";
import type { NextResponse } from "next/server";
import { parseCookies, ownerCookieOptions, OWNER_COOKIE } from "@/lib/security/session";
import { ADMIN_TOKEN_TTL, USER_TOKEN_TTL, createToken, readToken } from "./tokens";
import { adminSubject, verifyAdminCredentials } from "@/lib/services/authService";
import type { Repositories } from "@/lib/repositories";
import type { User } from "@/lib/domain/users";
import { forbidden, unauthorized } from "@/lib/security/errors";

export const USER_COOKIE = "ndp_user";
export const ADMIN_COOKIE = "ndp_admin";

function cookieOptions(request: NextRequest, maxAge: number) {
  const forwarded = request.headers.get("x-forwarded-proto");
  const secure = forwarded === "https" || new URL(request.url).protocol === "https:";
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge };
}

export function setUserCookie(response: NextResponse, request: NextRequest, userId: string): void {
  response.cookies.set({ ...cookieOptions(request, USER_TOKEN_TTL), name: USER_COOKIE, value: createToken(userId, USER_TOKEN_TTL) });
}

export function setAdminCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({
    ...cookieOptions(request, ADMIN_TOKEN_TTL),
    name: ADMIN_COOKIE,
    value: createToken(adminSubject(), ADMIN_TOKEN_TTL),
  });
}

export function clearAuthCookies(response: NextResponse, request: NextRequest): void {
  const options = { ...cookieOptions(request, 0), maxAge: 0 };
  response.cookies.set({ ...options, name: USER_COOKIE, value: "" });
  response.cookies.set({ ...options, name: ADMIN_COOKIE, value: "" });
}

/** 로그인하면 소유자 쿠키를 회원의 ownerKey 로 바꾼다 (기존 게스트 프로젝트는 그대로). */
export function bindOwnerCookie(response: NextResponse, request: NextRequest, ownerKey: string): void {
  response.cookies.set({ ...ownerCookieOptions(request), name: OWNER_COOKIE, value: ownerKey });
}

export function resetOwnerCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({ ...cookieOptions(request, 0), name: OWNER_COOKIE, value: "" });
}

function readSubject(request: NextRequest, name: string): string | null {
  const cookies = parseCookies(request.headers.get("cookie"));
  return readToken(cookies[name]);
}

export function currentUser(repos: Repositories, request: NextRequest): User | null {
  const subject = readSubject(request, USER_COOKIE);
  if (!subject) return null;
  const user = repos.users.get(subject);
  if (!user || user.status === "suspended") return null;
  return user;
}

export function requireUser(repos: Repositories, request: NextRequest): User {
  const subject = readSubject(request, USER_COOKIE);
  if (!subject) throw unauthorized("로그인이 필요합니다.");
  const user = repos.users.get(subject);
  if (!user) throw unauthorized("로그인이 필요합니다.");
  if (user.status === "suspended") throw forbidden("정지된 계정입니다.");
  return user;
}

export function isAdmin(request: NextRequest): boolean {
  const subject = readSubject(request, ADMIN_COOKIE);
  return subject === adminSubject();
}

export function requireAdmin(request: NextRequest): void {
  if (!isAdmin(request)) throw unauthorized("관리자 로그인이 필요합니다.");
}

export function adminLoginOk(id: string, password: string, repos?: Repositories): boolean {
  return verifyAdminCredentials(id, password, repos);
}
