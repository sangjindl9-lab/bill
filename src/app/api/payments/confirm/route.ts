import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireUser } from "@/lib/auth/cookies";
import { confirmOrder } from "@/lib/services/paymentService";
import { forbidden, notFound } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  orderId: z.string().min(6).max(80),
  paymentKey: z.string().max(300).optional(),
  amountKrw: z.number().int().min(0).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const store = repos();
    const user = requireUser(store, request);
    const body = await readJson(request, schema);
    const payment = store.payments.getByOrderId(body.orderId);
    if (!payment) throw notFound("주문을 찾을 수 없습니다.");
    if (payment.ownerKey !== user.ownerKey) throw forbidden();
    const updated = await confirmOrder(store, body.orderId, { paymentKey: body.paymentKey, amountKrw: body.amountKrw });
    return ok({ payment: { orderId: updated.orderId, status: updated.status, paidAt: updated.paidAt } });
  } catch (error) {
    return fail(error);
  }
}
