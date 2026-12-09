import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { bindOwnerCookie, clearAdminCookie, setUserCookie } from "@/lib/auth/cookies";
import { publicUser, signup } from "@/lib/services/authService";
import { claimGuestWork } from "@/lib/services/claimService";
import { readOwner } from "@/lib/security/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().max(120),
  name: z.string().max(40).default(""),
  password: z.string().min(8).max(100),
});

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request, schema);
    const store = repos();
    const guestOwnerKey = readOwner(request);
    const user = signup(store, { email: body.email, name: body.name ?? "", password: body.password });
    claimGuestWork(store, guestOwnerKey, user.ownerKey);
    const response = ok({ user: publicUser(user) }, { status: 201 });
    setUserCookie(response, request, user.id);
    bindOwnerCookie(response, request, user.ownerKey);
    // 회원 세션과 관리자 세션은 섞지 않는다.
    clearAdminCookie(response, request);
    return response;
  } catch (error) {
    return fail(error);
  }
}
