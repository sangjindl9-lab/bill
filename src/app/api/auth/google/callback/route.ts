import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { config, hasGoogleLogin } from "@/lib/config";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, currentUser, setUserCookie } from "@/lib/auth/cookies";
import { loginWithGoogle } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { readOwner } from "@/lib/security/session";
import { GOOGLE_NEXT_COOKIE, GOOGLE_STATE_COOKIE } from "../route";


export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface TokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface TokenInfo {
  aud?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  error_description?: string;
}

function redirectUri(request: NextRequest): string {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return `${proto}://${host}/api/auth/google/callback`;
}

function failTo(request: NextRequest, code: string): NextResponse {
  const response = NextResponse.redirect(new URL(`/login?error=${code}`, request.url));
  response.cookies.set({ name: GOOGLE_STATE_COOKIE, value: "", maxAge: 0, path: "/" });
  response.cookies.set({ name: GOOGLE_NEXT_COOKIE, value: "", maxAge: 0, path: "/" });
  return response;
}

/** Google 동의 화면에서 돌아온다: code 교환 → id_token 검증 → 회원 세션 발급. */
export async function GET(request: NextRequest) {
  if (!hasGoogleLogin()) return failTo(request, "google_not_configured");

  const params = request.nextUrl.searchParams;
  const error = params.get("error");
  if (error) return failTo(request, "google_cancelled");

  const code = params.get("code");
  const state = params.get("state");
  const cookieState = request.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  if (!code || !state || !cookieState || state !== cookieState) return failTo(request, "google_state_mismatch");

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri(request),
      grant_type: "authorization_code",
    }),
  });
  const token = (await tokenResponse.json().catch(() => ({}))) as TokenResponse;
  if (!tokenResponse.ok || !token.id_token) {
    return failTo(request, "google_token_failed");
  }

  // id_token 은 Google 의 tokeninfo 로 검증한다(서명·만료·audience 확인).
  const infoResponse = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token.id_token)}`,
    { headers: { accept: "application/json" } },
  );
  const info = (await infoResponse.json().catch(() => ({}))) as TokenInfo;
  if (!infoResponse.ok || !info.email) return failTo(request, "google_token_invalid");
  if (info.aud !== config.googleClientId) return failTo(request, "google_audience_mismatch");
  if (info.email_verified === false || info.email_verified === "false") return failTo(request, "google_email_unverified");

  const store = repos();
  // 이미 다른 회원으로 로그인된 브라우저라면 그 계정의 작업을 넘겨받지 않는다.
  const alreadySignedIn = currentUser(store, request) !== null;
  const guestOwnerKey = alreadySignedIn ? null : readOwner(request);

  let result;
  try {
    result = loginWithGoogle(store, { email: info.email, name: info.name });
  } catch {
    return failTo(request, "google_login_failed");
  }
  claimGuestWork(store, guestOwnerKey, result.user.ownerKey);

  const nextCookie = request.cookies.get(GOOGLE_NEXT_COOKIE)?.value;
  const next = nextCookie && nextCookie.startsWith("/") ? nextCookie : "/workspace";
  const response = NextResponse.redirect(new URL(next, request.url));
  setUserCookie(response, request, result.user.id);
  bindOwnerCookie(response, request, result.user.ownerKey);
  clearAdminCookie(response, request);
  response.cookies.set({ name: GOOGLE_STATE_COOKIE, value: "", maxAge: 0, path: "/" });
  response.cookies.set({ name: GOOGLE_NEXT_COOKIE, value: "", maxAge: 0, path: "/" });
  return response;
}
