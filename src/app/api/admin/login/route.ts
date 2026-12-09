import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { adminLoginOk, isAdmin, setAdminCookie } from "@/lib/auth/cookies";
import { HttpError, unauthorized } from "@/lib/security/errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().max(80), password: z.string().max(100) });

/** 무차별 대입 방지: 같은 IP 에서 10분에 10회 넘게 틀리면 잠시 막는다. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map<string, { count: number; firstAt: number }>();

function clientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

function tooManyAttempts(key: string, now = Date.now()): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (now - entry.firstAt > WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(key: string, now = Date.now()): void {
  const entry = failures.get(key);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    failures.set(key, { count: 1, firstAt: now });
    return;
  }
  entry.count += 1;
}

export async function POST(request: NextRequest) {
  const key = clientKey(request);
  try {
    if (tooManyAttempts(key)) {
      throw new HttpError(429, "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.", "too_many_attempts");
    }
    const body = await readJson(request, schema);
    const store = repos();
    if (!adminLoginOk(body.id, body.password, store)) {
      recordFailure(key);
      throw unauthorized("관리자 아이디 또는 비밀번호가 맞지 않습니다.");
    }
    failures.delete(key);
    const response = ok({ admin: true });
    response.headers.set("Cache-Control", "no-store");
    setAdminCookie(response, request);
    return response;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      // 실패 응답은 캐시되지 않도록 한다.
      const response = fail(error);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    const response = fail(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}

export async function GET(request: NextRequest) {
  const response = ok({ admin: isAdmin(request) });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
