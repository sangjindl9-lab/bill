import type { NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { parsePaymentStatus, paymentsCsv, validatePeriod } from "@/lib/services/adminOpsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const params = request.nextUrl.searchParams;
    const csv = paymentsCsv(repos(), {
      period: validatePeriod(params.get("period")),
      status: parsePaymentStatus(params.get("status")),
      q: params.get("q") ?? "",
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="ndp-payments-${stamp}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
