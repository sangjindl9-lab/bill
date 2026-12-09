"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";

interface ConfirmResponse {
  payment: { orderId: string; status: string; paidAt: string | null };
}

export default function CheckoutSuccessPage() {
  const [message, setMessage] = useState("결제 결과를 확인하는 중입니다…");
  const [ok, setOk] = useState<boolean | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("orderId");
    const paymentKey = params.get("paymentKey") ?? params.get("imp_uid") ?? undefined;
    const amount = Number(params.get("amount") ?? "0");
    if (!orderId) {
      setOk(false);
      setMessage("주문번호가 없습니다. 결제가 완료되지 않았을 수 있습니다.");
      return;
    }
    apiFetch<ConfirmResponse>("/api/payments/confirm", {
      method: "POST",
      body: JSON.stringify({ orderId, paymentKey, amountKrw: Number.isFinite(amount) ? amount : undefined }),
    })
      .then((data) => {
        setOk(data.payment.status === "paid");
        setMessage(
          data.payment.status === "paid"
            ? "결제가 완료되어 크레딧·요금제가 반영되었습니다."
            : `결제 상태: ${data.payment.status}`,
        );
      })
      .catch((error) => {
        setOk(false);
        setMessage(error instanceof ApiError ? error.message : "결제 승인을 확인하지 못했습니다.");
      });
  }, []);

  return (
    <div className="auth-shell" data-testid="checkout-success">
      <div className="auth-card stack">
        <h1 style={{ margin: 0 }}>{ok === null ? "확인 중" : ok ? "결제 완료" : "결제 미완료"}</h1>
        <p className="muted" data-testid="checkout-success-message">{message}</p>
        <div className="row">
          <a className="btn btn-primary" href="/workspace">작업실로</a>
          <a className="btn" href="/plans">요금제 보기</a>
        </div>
      </div>
    </div>
  );
}
