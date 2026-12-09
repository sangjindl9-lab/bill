import { NextResponse, type NextRequest } from "next/server";
import type { ZodSchema } from "zod";
import { HttpError } from "@/lib/security/errors";
import { logError } from "@/lib/security/redact";
import { ensureOwner, ownerCookieOptions, readOwner } from "@/lib/security/session";
import { currentUser } from "@/lib/auth/cookies";
import type { Repositories } from "@/lib/repositories";

export function ok(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function fail(error: unknown): NextResponse {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message, code: error.code ?? null }, { status: error.status });
  }
  logError("api_error", error);
  return NextResponse.json({ error: "서버에서 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}

/** 소유자 쿠키를 응답에 붙인다. */
export function withOwnerCookie(
  response: NextResponse,
  ownerKey: string,
  request?: NextRequest,
): NextResponse {
  const options = ownerCookieOptions(request);
  response.cookies.set({ ...options, value: ownerKey });
  return response;
}

export function ownerFrom(request: NextRequest): { ownerKey: string; shouldSetCookie: boolean } {
  return ensureOwner(request);
}

/**
 * 요청의 소유자 키.
 * 로그인한 회원이면 언제나 **세션의 회원 소유자 키**를 쓴다(쿠키 값이 아니라).
 * 쿠키(ndp_owner)만으로 회원 프로젝트에 접근하는 길을 막기 위한 기준점이다.
 */
export function resolveOwnerKey(repos: Repositories, request: NextRequest): string | null {
  const user = currentUser(repos, request);
  if (user) return user.ownerKey;
  const cookieKey = readOwner(request);
  // 회원의 ownerKey 가 쿠키에 남아 있더라도(예전에 발급된 쿠키) 세션 없이는 인정하지 않는다.
  if (cookieKey && repos.users.findByOwnerKey(cookieKey)) return null;
  return cookieKey;
}

/** 쓰기 요청의 소유자 키·쿠키 발급 여부 (회원이면 세션 기준) */
export function ownerForWrite(
  repos: Repositories,
  request: NextRequest,
): { ownerKey: string; shouldSetCookie: boolean } {
  const user = currentUser(repos, request);
  if (user) return { ownerKey: user.ownerKey, shouldSetCookie: false };
  return ensureOwner(request);
}

export async function readJson<T>(request: NextRequest, schema: ZodSchema<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "요청 본문을 읽지 못했습니다.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpError(
      400,
      `${first?.path.join(".") || "요청"}: ${first?.message ?? "형식이 올바르지 않습니다."}`,
      "invalid_body",
    );
  }
  return parsed.data;
}

export function searchParam(request: NextRequest, key: string): string | null {
  return request.nextUrl.searchParams.get(key);
}
