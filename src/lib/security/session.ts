import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Project } from "@/lib/domain/types";
import { forbidden, notFound, unauthorized } from "./errors";
import { readToken } from "@/lib/auth/tokens";
import { repos } from "@/lib/repos";

export const OWNER_COOKIE = "ndp_owner";

export function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      // 깨진 쿠키 값은 무시한다.
    }
  }
  return out;
}

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const USER_COOKIE_NAME = "ndp_user";

/**
 * 요청의 소유자 키.
 * - 로그인 세션(ndp_user)이 있으면 **언제나 그 회원의 키**를 쓴다. 프로젝트뿐 아니라
 *   사용량·고정 배너·브랜드 키트·일괄 제작·알림도 계정 기준으로 묶인다.
 * - 세션이 없으면 쿠키의 게스트 키를 쓴다. 다만 그 키가 회원 계정의 것이면 인정하지 않는다
 *   (로그아웃한 뒤 키 값만으로 회원 자료를 열 수 없다).
 * - 예전의 x-ndp-owner 헤더 방식은 받지 않는다.
 */
function readOwnerFromRequest(request: Request): string | null {
  const cookies = parseCookies(request.headers.get("cookie"));
  const cookie = cookies[OWNER_COOKIE];
  const cookieKey = cookie && KEY_PATTERN.test(cookie) ? cookie : null;
  try {
    const store = repos();
    const subject = readToken(cookies[USER_COOKIE_NAME], Date.now(), "user");
    if (subject) {
      const user = store.users.get(subject);
      if (user && user.status !== "suspended") return user.ownerKey;
    }
    if (cookieKey && store.users.findByOwnerKey(cookieKey)) return null;
  } catch {
    // 회원 조회를 할 수 없으면 안전하게 접근을 막는다.
    return null;
  }
  return cookieKey;
}

export function newOwnerKey(): string {
  return randomBytes(18).toString("base64url");
}

/**
 * 쓰기 요청의 소유자 키. 쿠키가 없으면 새 키를 만들어 응답 쿠키로 내려준다.
 * 로그인 없이 쓰는 제품이지만, 서버는 브라우저(소유자)별로 프로젝트 접근을 검사한다.
 */
export function ensureOwner(request: NextRequest): { ownerKey: string; shouldSetCookie: boolean } {
  const existing = readOwnerFromRequest(request);
  if (existing) return { ownerKey: existing, shouldSetCookie: false };
  return { ownerKey: newOwnerKey(), shouldSetCookie: true };
}

/** 읽기 요청: 쿠키가 없으면 null (빈 목록 등으로 응답) */
export function readOwner(request: Request): string | null {
  return readOwnerFromRequest(request);
}

/** 프로젝트 ID 조회 결과에 대한 서버 접근 검사 */
export function requireProject(project: Project | null, ownerKey: string | null): Project {
  if (!ownerKey) throw unauthorized();
  if (!project) throw notFound("프로젝트를 찾을 수 없습니다.");
  if (project.ownerKey !== ownerKey) throw forbidden();
  return project;
}

export function ownerCookieOptions(request?: Request) {
  // https 로 접속했을 때만 Secure 를 붙인다. http 로컬·검증 환경에서도 쿠키가 유지된다.
  const forwarded = request?.headers.get("x-forwarded-proto");
  const url = request ? new URL(request.url) : null;
  const secure = forwarded === "https" || url?.protocol === "https:";
  return {
    name: OWNER_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  };
}
