import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { adminLoginOk, isAdmin, setAdminCookie } from "@/lib/auth/cookies";
import { unauthorized } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().max(80), password: z.string().max(100) });

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    if (!adminLoginOk(body.id, body.password, store)) throw unauthorized("관리자 아이디 또는 비밀번호가 맞지 않습니다.");
    const response = ok({ admin: true });
    setAdminCookie(response, request);
    return response;
  } catch (error) {
    return fail(error);
  }
}

export async function GET(request: NextRequest) {
  return ok({ admin: isAdmin(request) });
}
