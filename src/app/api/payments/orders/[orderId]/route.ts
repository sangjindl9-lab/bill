import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireUser } from "@/lib/auth/cookies";
import { forbidden, notFound } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 주문 1건의 상태 — 결제 결과 페이지가 승인 직후 상태를 확인할 때 쓴다. 본인 주문만 보인다. */
export async function GET(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  try {
    const store = repos();
    const user = requireUser(store, request);
    const { orderId } = await context.params;
    const payment = store.payments.getByOrderId(orderId);
    if (!payment) throw notFound("주문을 찾을 수 없습니다.");
    if (payment.ownerKey !== user.ownerKey) throw forbidden();
    return ok({
      payment: {
        orderId: payment.orderId,
        itemName: payment.itemName,
        itemKind: payment.itemKind,
        itemId: payment.itemId,
        amountKrw: payment.amountKrw,
        status: payment.status,
        provider: payment.provider,
        mode: payment.mode,
        paidAt: payment.paidAt,
        receiptUrl: payment.receiptUrl,
        failureReason: payment.failureReason,
        refundedAt: payment.refundedAt ?? null,
        createdAt: payment.createdAt,
      },
    });
  } catch (error) {
    return fail(error);
  }
}
