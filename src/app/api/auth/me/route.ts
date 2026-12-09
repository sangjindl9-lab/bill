import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { currentUser } from "@/lib/auth/cookies";
import { publicUser } from "@/lib/services/authService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = currentUser(repos(), request);
    return ok({ user: user ? publicUser(user) : null });
  } catch (error) {
    return fail(error);
  }
}
