"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { PAYMENT_STATUS_LABEL, type PaymentStatus } from "@/lib/domain/payments";

interface OrderView {
  orderId: string;
  itemName: string;
  itemKind: "plan" | "credit";
  itemId: string;
  amountKrw: number;
  status: PaymentStatus;
  provider: string;
  mode: string;
  paidAt: string | null;
  receiptUrl: string | null;
  failureReason: string | null;
  refundedAt: string | null;
  createdAt: string;
}

const RESULT_TEXT: Record<string, string> = {
  paid: "결제가 승인되어 요금제·크레딧에 반영했습니다.",
  already_paid: "이미 승인된 주문입니다. 크레딧은 중복 지급되지 않습니다.",
  auth_failed: "결제창 인증이 완료되지 않았습니다.",
  amount_mismatch: "결제 금액이 주문 금액과 달라 승인하지 않았습니다.",
  client_mismatch: "가맹점 키가 저장된 값과 달라 승인하지 않았습니다.",
  signature_mismatch: "결제 응답의 위변조 검증에 실패해 승인하지 않았습니다.",
  tid_missing: "거래 번호(tid)가 없어 승인하지 않았습니다.",
  approve_failed: "나이스페이먼츠 승인에 실패했습니다.",
  pg_not_configured: "PG 키가 등록되지 않아 결제를 승인하지 않았습니다.",
  order_not_found: "주문을 찾을 수 없습니다.",
  order_id_missing: "주문번호가 전달되지 않았습니다.",
  server_error: "결제 결과를 처리하는 중 오류가 발생했습니다.",
};

function won(value: number): string {
  return `${value.toLocaleString("ko-KR")}원`;
}

function when(value: string | null): string {
  if (!value) return "-";
  try {
    return new Date(value).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return value;
  }
}

export default function CheckoutCompletePage() {
  const [orderId, setOrderId] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setOrderId(params.get("orderId"));
    setResult(params.get("result"));
  }, []);

  const load = useCallback(async (id: string) => {
    try {
      const data = await apiFetch<{ payment: OrderView }>(`/api/payments/orders/${encodeURIComponent(id)}`);
      setOrder(data.payment);
      setError(null);
      return data.payment;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setNeedLogin(true);
        return null;
      }
      setError(err instanceof Error ? err.message : "주문 상태를 불러오지 못했습니다.");
      return null;
    }
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const first = await load(orderId);
      if (cancelled) return;
      // 승인 API 가 같은 요청에서 끝나지만, 늦게 도착하는 경우를 대비해 대기 상태면 몇 번 더 확인한다.
      let current = first;
      for (let attempt = 0; attempt < 4 && current && current.status === "pending"; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        current = await load(orderId);
        if (cancelled) return;
        setTries(attempt + 1);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, load]);

  const status = order?.status ?? null;
  const headline = useMemo(() => {
    if (loading) return "결제 결과를 확인하는 중입니다…";
    if (!order) return "결제 결과를 확인할 수 없습니다";
    if (status === "paid") return "결제가 완료되었습니다";
    if (status === "pending") return "결제 승인을 확인하는 중입니다";
    if (status === "refunded") return "환불된 주문입니다";
    return "결제가 완료되지 않았습니다";
  }, [loading, order, status]);

  return (
    <div className="stack checkout-shell" data-testid="checkout-complete">
      <div className="page-head">
        <div>
          <h1>{headline}</h1>
          <p className="muted">
            결제는 PG 승인 결과를 서버에서 다시 확인한 뒤에만 반영됩니다. 이 화면은 확인이 끝나면 자동으로 갱신됩니다.
          </p>
        </div>
      </div>

      {error && (
        <div className="notice notice-danger" role="alert" data-testid="complete-error">
          {error}
        </div>
      )}

      {!orderId && !loading && (
        <div className="notice notice-warn" data-testid="complete-no-order">
          주문번호가 없습니다. 요금제 화면에서 다시 결제해 주세요.
        </div>
      )}

      {needLogin && (
        <div className="notice notice-warn" data-testid="complete-need-login">
          결제 결과는 계정에 묶여 있습니다.{" "}
          <a href={`/login?next=${encodeURIComponent(`/checkout/complete?orderId=${orderId ?? ""}`)}`}>로그인</a>하면 주문 상태를 확인할 수 있습니다.
        </div>
      )}

      {order && (
        <div className="checkout-grid">
          <section className="card stack" data-testid="complete-summary">
            <h2 style={{ margin: 0 }}>주문 정보</h2>
            <div className="checkout-item">
              <div>
                <strong>{order.itemName}</strong>
                <p className="small muted" style={{ margin: "4px 0 0" }}>
                  주문번호 {order.orderId}
                </p>
              </div>
              <span className="checkout-amount" data-testid="complete-amount">
                {won(order.amountKrw)}
              </span>
            </div>
            <div className="row between small">
              <span className="muted">상태</span>
              <span data-testid="complete-status">
                {PAYMENT_STATUS_LABEL[order.status]}
                {order.status === "pending" && tries > 0 ? ` · 확인 중 (${tries + 1})` : ""}
              </span>
            </div>
            <div className="row between small">
              <span className="muted">결제 시각</span>
              <span>{when(order.paidAt)}</span>
            </div>
            {order.receiptUrl && (
              <div className="row between small">
                <span className="muted">매출전표</span>
                <a href={order.receiptUrl} target="_blank" rel="noreferrer">
                  영수증 보기
                </a>
              </div>
            )}
            {order.failureReason && (
              <div className="notice notice-warn small" data-testid="complete-failure">
                {order.failureReason}
              </div>
            )}
            {result && RESULT_TEXT[result] && (
              <div className="notice notice-info small" data-testid="complete-result-text">
                {RESULT_TEXT[result]}
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              {order.status === "paid" ? (
                <>
                  <a className="btn btn-primary" href="/new">
                    상세페이지 만들기
                  </a>
                  <a className="btn" href="/workspace">
                    작업실로
                  </a>
                </>
              ) : (
                <>
                  <a className="btn btn-primary" href={`/checkout?kind=${order.itemKind}&id=${order.itemId}`}>
                    결제 다시 시도
                  </a>
                  <a className="btn" href="/plans">
                    요금제로
                  </a>
                </>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (orderId) {
                    setLoading(true);
                    void load(orderId).then(() => setLoading(false));
                  }
                }}
                data-testid="complete-refresh"
              >
                상태 새로고침
              </button>
            </div>
          </section>

          <aside className="card stack" data-testid="complete-help">
            <h2 style={{ margin: 0 }}>안내</h2>
            <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
              <li>승인된 결제만 요금제·크레딧에 반영됩니다. 대기 상태에서는 크레딧이 늘지 않습니다.</li>
              <li>디지털 상품 특성상 생성 전에는 전액 환불, 생성 후에는 사용한 크레딧을 제외하고 환불합니다.</li>
              <li>월 제공 크레딧은 해당 결제 주기에만 사용할 수 있으며 다음 달로 이월되지 않습니다.</li>
              <li>결제가 두 번 승인된 것 같으면 고객센터로 주문번호를 알려 주세요. 중복 지급분은 회수·환불 처리합니다.</li>
            </ul>
          </aside>
        </div>
      )}

      {loading && !order && <p className="muted small">주문 상태를 불러오는 중입니다…</p>}
    </div>
  );
}
