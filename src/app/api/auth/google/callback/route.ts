import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { config, hasGoogleLogin } from "@/lib/config";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, currentUser, setUserCookie } from "@/lib/auth/cookies";
import { loginWithGoogle } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { readOwner } from "@/lib/security/session";
import { HttpError } from "@/lib/security/errors";
import { markTrialConsumed, trialSignals, withDeviceCookie } from "@/lib/security/trial";
import { GOOGLE_NEXT_COOKIE, GOOGLE_STATE_COOKIE, googleRedirectUri, publicUrl } from "@/lib/auth/google";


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

function failTo(request: NextRequest, code: string): NextResponse {
  const response = NextResponse.redirect(publicUrl(request, `/login?error=${code}`));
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
      redirect_uri: googleRedirectUri(request),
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
  } catch (error) {
    // 점·플러스·googlemail.com 변형으로 같은 메일함의 새 계정(무료 체험 중복)을 만들려는 경우
    if (error instanceof HttpError && error.code === "google_email_variant") {
      return failTo(request, "google_email_variant");
    }
    return failTo(request, "google_login_failed");
  }
  claimGuestWork(store, guestOwnerKey, result.user.ownerKey);
  // Google 이 이메일 소유를 확인해 주었으므로 인증 완료로 기록한다.
  store.settings.set(`email-verified:${result.user.id}`, new Date().toISOString());

  const nextCookie = request.cookies.get(GOOGLE_NEXT_COOKIE)?.value;
  const next = nextCookie && nextCookie.startsWith("/") ? nextCookie : "/workspace";
  const response = NextResponse.redirect(publicUrl(request, next));
  setUserCookie(response, request, result.user.id);
  bindOwnerCookie(response, request, result.user.ownerKey);
  clearAdminCookie(response, request);
  // 같은 기기·IP 에서 이미 무료 체험을 썼다면 이 계정의 무료 1건도 주지 않는다.
  const signals = withDeviceCookie(response, request, trialSignals(request));
  markTrialConsumed(store, result.user.ownerKey, signals);
  response.cookies.set({ name: GOOGLE_STATE_COOKIE, value: "", maxAge: 0, path: "/" });
  response.cookies.set({ name: GOOGLE_NEXT_COOKIE, value: "", maxAge: 0, path: "/" });
  return response;
}
