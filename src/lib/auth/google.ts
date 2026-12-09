/** Google 로그인(OAuth 2.0) 공용 상수·URL — 라우트 파일은 HTTP 메서드만 내보낼 수 있어 여기에 둔다. */
import type { NextRequest } from "next/server";

export const GOOGLE_STATE_COOKIE = "ndp_oauth_state";
export const GOOGLE_NEXT_COOKIE = "ndp_oauth_next";

/** 프록시 뒤에서도 공개 주소로 리다이렉트하기 위한 절대 URL */
export function publicUrl(request: NextRequest, path: string): string {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return `${proto}://${host}${path}`;
}

export function googleRedirectUri(request: NextRequest): string {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return `${proto}://${host}/api/auth/google/callback`;
}
