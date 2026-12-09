import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireUser } from "@/lib/auth/cookies";
import { planOverview } from "@/lib/plans/service";
import { PAYMENT_POLICY } from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const store = repos();
    const user = requireUser(store, request);
    return ok({
      payments: store.payments.listByOwner(user.ownerKey),
      plan: planOverview(store, user.ownerKey),
      policy: PAYMENT_POLICY,
    });
  } catch (error) {
    return fail(error);
  }
}
