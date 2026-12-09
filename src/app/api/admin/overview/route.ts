import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { adminOverview } from "@/lib/services/authService";
import { PAYMENT_POLICY, pgStatus } from "@/lib/services/paymentService";
import { PLANS } from "@/lib/domain/phase23";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const store = repos();
    const overview = adminOverview(store);
    const payments = store.payments.listAll(100);
    return ok({
      ...overview,
      pg: pgStatus(store),
      payments,
      plans: PLANS.map((plan) => ({ id: plan.id, name: plan.name, monthlyProjects: plan.monthlyProjects, priceKrw: plan.priceKrw })),
      paymentPolicy: PAYMENT_POLICY,
    });
  } catch (error) {
    return fail(error);
  }
}
