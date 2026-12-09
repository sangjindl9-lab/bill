import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { adminOverview } from "@/lib/services/authService";
import { PAYMENT_POLICY, pgStatus } from "@/lib/services/paymentService";
import { effectivePlans, lastTestResults, maskedKeyStatus, readAiOps, syncRuntimeOps } from "@/lib/services/opsService";
import { dashboardView, systemStatus } from "@/lib/services/adminOpsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const store = repos();
    syncRuntimeOps(store);
    const overview = adminOverview(store);
    const payments = store.payments.listAll(100);
    return ok({
      ...overview,
      pg: pgStatus(store),
      payments,
      plans: effectivePlans(store).map((plan) => ({
        id: plan.id,
        name: plan.name,
        monthlyProjects: plan.monthlyProjects,
        priceKrw: plan.priceKrw,
      })),
      paymentPolicy: PAYMENT_POLICY,
      dashboard: dashboardView(store),
      ai: readAiOps(store),
      aiKeys: maskedKeyStatus(store),
      providerTests: lastTestResults(store),
      system: systemStatus(store),
    });
  } catch (error) {
    return fail(error);
  }
}
