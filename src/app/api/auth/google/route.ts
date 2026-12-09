import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { config, hasGoogleLogin } from "@/lib/config";
import { GOOGLE_NEXT_COOKIE, GOOGLE_STATE_COOKIE, googleRedirectUri, publicUrl } from "@/lib/auth/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Google 동의 화면으로 보낸다. state 는 쿠키에 두고 콜백에서 대조한다(CSRF 방지). */
export async function GET(request: NextRequest) {
  if (!hasGoogleLogin()) {
    return NextResponse.redirect(publicUrl(request, "/login?error=google_not_configured"));
  }
  const state = randomBytes(16).toString("base64url");
  const nextParam = request.nextUrl.searchParams.get("next");
  const next = nextParam && nextParam.startsWith("/") ? nextParam : "/workspace";
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: googleRedirectUri(request),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
    access_type: "online",
    include_granted_scopes: "true",
  });
  const response = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  const secure = googleRedirectUri(request).startsWith("https://");
  response.cookies.set({
    name: GOOGLE_STATE_COOKIE,
    value: state,
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 10,
  });
  response.cookies.set({ name: GOOGLE_NEXT_COOKIE, value: next, httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 60 * 10 });
  return response;
}
