import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { testProvider } from "@/lib/services/opsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ provider: z.enum(["openai", "gemini"]) });

export async function POST(request: NextRequest) {
  try {
    requireAdmin(request);
    const body = await readJson(request, schema);
    const result = await testProvider(repos(), body.provider);
    return ok({ result });
  } catch (error) {
    return fail(error);
  }
}
