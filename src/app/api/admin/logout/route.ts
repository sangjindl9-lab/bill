import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { clearAuthCookies } from "@/lib/auth/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const response = ok({ loggedOut: true });
    clearAuthCookies(response, request);
    return response;
  } catch (error) {
    return fail(error);
  }
}
