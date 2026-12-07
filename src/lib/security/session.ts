import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Project } from "@/lib/domain/types";
import { forbidden, notFound, unauthorized } from "./errors";

export const OWNER_COOKIE = "ndp_owner";

export function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function readOwnerFromRequest(request: Request): string | null {
  const header = request.headers.get("x-ndp-owner");
  if (header && /^[A-Za-z0-9_-]{8,80}$/.test(header)) return header;
  const cookies = parseCookies(request.headers.get("cookie"));
  const cookie = cookies[OWNER_COOKIE];
  if (cookie && /^[A-Za-z0-9_-]{8,80}$/.test(cookie)) return cookie;
  return null;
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
