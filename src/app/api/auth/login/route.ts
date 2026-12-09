import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, setUserCookie } from "@/lib/auth/cookies";
import { login, publicUser } from "@/lib/services/authService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ email: z.string().max(120), password: z.string().min(1).max(100) });

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const user = login(repos(), body);
    const response = ok({ user: publicUser(user) });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    return response;
  } catch (error) {
    return fail(error);
  }
}
