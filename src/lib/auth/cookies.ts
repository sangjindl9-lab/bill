import type { NextRequest } from "next/server";
import type { NextResponse } from "next/server";
import { newOwnerKey, parseCookies, ownerCookieOptions, OWNER_COOKIE } from "@/lib/security/session";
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
  response.cookies.set({
    ...cookieOptions(request, USER_TOKEN_TTL),
    name: USER_COOKIE,
    value: createToken(userId, USER_TOKEN_TTL, Date.now(), "user"),
  });
}

export function setAdminCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({
    ...cookieOptions(request, ADMIN_TOKEN_TTL),
    name: ADMIN_COOKIE,
    value: createToken(adminSubject(), ADMIN_TOKEN_TTL, Date.now(), "admin"),
  });
}

/** 회원 로그인·로그아웃 시 관리자 세션이 남아 있지 않도록 즉시 지운다. */
export function clearAdminCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({ ...cookieOptions(request, 0), maxAge: 0, name: ADMIN_COOKIE, value: "" });
}

export function clearAuthCookies(response: NextResponse, request: NextRequest): void {
  const options = { ...cookieOptions(request, 0), maxAge: 0 };
  response.cookies.set({ ...options, name: USER_COOKIE, value: "" });
  response.cookies.set({ ...options, name: ADMIN_COOKIE, value: "" });
}

/**
 * 로그인·회원가입 시 소유자 쿠키를 **회원 키가 아닌 새 게스트 키**로 바꾼다.
 *
 * 회원의 ownerKey 를 쿠키에 담아 두면, 그 쿠키 값만으로(로그아웃 후에도) 회원 프로젝트에
 * 접근할 수 있다. 회원 요청은 세션(ndp_user)으로 소유자를 판정하고, 쿠키에는 게스트 키만 둔다.
 */
export function bindOwnerCookie(response: NextResponse, request: NextRequest, _ownerKey?: string): void {
  response.cookies.set({ ...ownerCookieOptions(request), name: OWNER_COOKIE, value: newOwnerKey() });
}

export function resetOwnerCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({ ...cookieOptions(request, 0), name: OWNER_COOKIE, value: "" });
}

function readSubject(request: NextRequest, name: string, purpose: "user" | "admin" = "user"): string | null {
  const cookies = parseCookies(request.headers.get("cookie"));
  return readToken(cookies[name], Date.now(), purpose);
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
  // 관리자 세션은 관리자 용도로 서명된 전용 쿠키로만 인정한다. 회원 쿠키(ndp_user)와 섞이지 않는다.
  const subject = readSubject(request, ADMIN_COOKIE, "admin");
  if (!subject) return false;
  return subject === adminSubject();
}

export function requireAdmin(request: NextRequest): void {
  if (!isAdmin(request)) throw unauthorized("관리자 로그인이 필요합니다.");
}

export function adminLoginOk(id: string, password: string, repos?: Repositories): boolean {
  return verifyAdminCredentials(id, password, repos);
}
