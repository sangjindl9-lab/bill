import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { refundPayment } from "@/lib/services/adminOpsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  reason: z.string().max(200).optional(),
  cancelWithPg: z.boolean().optional(),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    requireAdmin(request);
    const { id } = await context.params;
    const body = await readJson(request, schema);
    const result = await refundPayment(repos(), { paymentId: id, reason: body.reason }, { cancelWithPg: body.cancelWithPg });
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
