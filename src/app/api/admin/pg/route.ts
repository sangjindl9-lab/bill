import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { pgStatus, savePgConfig } from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  provider: z.enum(["nicepay", "toss", "portone"]).optional(),
  mode: z.enum(["test", "live"]).optional(),
  clientKey: z.string().max(200).optional(),
  secretKey: z.string().max(300).optional(),
  webhookSecret: z.string().max(300).optional(),
});

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    return ok({ pg: pgStatus(repos()) });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    requireAdmin(request);
    const body = await readJson(request, schema);
    const pg = savePgConfig(repos(), body);
    return ok({ pg });
  } catch (error) {
    return fail(error);
  }
}
