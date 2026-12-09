import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth/cookies";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { aiSettings } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    return ok(aiSettings(repos(), { admin: isAdmin(request) }));
  } catch (error) {
    return fail(error);
  }
}
