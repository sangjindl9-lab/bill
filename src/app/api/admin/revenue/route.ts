import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { parsePaymentStatus, revenueSummary, validatePeriod } from "@/lib/services/adminOpsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const params = request.nextUrl.searchParams;
    const summary = revenueSummary(repos(), {
      period: validatePeriod(params.get("period")),
      status: parsePaymentStatus(params.get("status")),
      q: params.get("q") ?? "",
      limit: Number(params.get("limit") ?? 100),
    });
    return ok(summary);
  } catch (error) {
    return fail(error);
  }
}
