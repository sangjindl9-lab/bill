"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { REVENUE_PERIOD_LABEL, type RevenuePeriod } from "@/lib/domain/adminOps";
import { PAYMENT_STATUS_LABEL } from "@/lib/domain/payments";
import type { RevenueSummary } from "@/lib/services/adminOpsService";
import { ShareBars } from "./charts";
import { num, shortDateTime, won } from "./format";

const PERIODS: RevenuePeriod[] = ["today", "week", "month", "all"];
const STATUSES = [
  { value: "all", label: "전체" },
  { value: "paid", label: "완료" },
  { value: "pending", label: "대기" },
  { value: "failed", label: "실패" },
  { value: "refunded", label: "환불" },
];

export default function AdminRevenue({ onChanged }: { onChanged: () => void }) {
  const [period, setPeriod] = useState<RevenuePeriod>("month");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<RevenueSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refundTarget, setRefundTarget] = useState<{ id: string; orderId: string; amountKrw: number; itemName: string } | null>(null);
  const [refundReason, setRefundReason] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ period, status });
    if (search.trim()) params.set("q", search.trim());
    const next = await apiFetch<RevenueSummary>(`/api/admin/revenue?${params.toString()}`);
    setData(next);
  }, [period, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load().catch((err: Error) => setError(err.message));
    }, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  async function refund() {
    if (!refundTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<{ message: string }>(`/api/admin/payments/${refundTarget.id}/refund`, {
        method: "POST",
        body: JSON.stringify({ reason: refundReason }),
      });
      setNotice(result.message);
      setRefundTarget(null);
      setRefundReason("");
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "환불 처리에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const exportHref = `/api/admin/revenue/export?period=${period}&status=${status}${
    search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""
  }`;

  return (
    <div className="stack" data-testid="admin-revenue">
      {error && <div className="notice notice-danger" role="alert">{error}</div>}
      {notice && <div className="notice notice-info small" data-testid="revenue-notice">{notice}</div>}

      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div className="admin-periods" role="tablist" aria-label="기간">
          {PERIODS.map((item) => (
            <button
              type="button"
              key={item}
              className={period === item ? "is-active" : ""}
              onClick={() => setPeriod(item)}
              data-testid={`revenue-period-${item}`}
            >
              {REVENUE_PERIOD_LABEL[item]}
            </button>
          ))}
        </div>
        <a className="btn btn-small" href={exportHref} download data-testid="revenue-csv">
          CSV 내보내기
        </a>
      </div>

      {data && (
        <>
          <div className="admin-kpi-grid">
            <div className="admin-kpi">
              <span>총 매출</span>
              <strong>{won(data.grossKrw)}</strong>
              <em>{data.periodLabel} · 결제 {num(data.paidCount)}건</em>
            </div>
            <div className="admin-kpi">
              <span>환불액</span>
              <strong>{won(data.refundKrw)}</strong>
              <em>환불 {num(data.refundCount)}건</em>
            </div>
            <div className="admin-kpi">
              <span>순 매출</span>
              <strong>{won(data.netKrw)}</strong>
              <em>총 매출 − 환불</em>
            </div>
            <div className="admin-kpi">
              <span>평균 결제액</span>
              <strong>{won(data.averageKrw)}</strong>
              <em>대기 {num(data.pendingCount)} · 실패 {num(data.failedCount)}</em>
            </div>
          </div>

          <section className="card stack">
            <h2 style={{ margin: 0 }}>요금제별 매출 분포</h2>
            <ShareBars
              rows={data.byPlan.map((row) => ({
                label: row.itemName,
                sub: `${num(row.count)}건`,
                value: row.amountKrw,
                percent: row.percent,
                tone: row.itemId === "credit-1" || row.itemId === "credit-10" ? "accent" : "primary",
              }))}
              format={won}
            />
          </section>

          <section className="card stack">
            <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
              <h2 style={{ margin: 0 }}>결제 내역 ({num(data.counts.all)})</h2>
              <div className="admin-filters">
                <div className="admin-status-filter" role="group" aria-label="상태 필터">
                  {STATUSES.map((item) => (
                    <button
                      type="button"
                      key={item.value}
                      className={status === item.value ? "is-active" : ""}
                      onClick={() => setStatus(item.value)}
                      data-testid={`revenue-status-${item.value}`}
                    >
                      {item.label}
                      <em>{num((data.counts as Record<string, number>)[item.value] ?? 0)}</em>
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  placeholder="주문번호·회원·상품 검색"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  style={{ maxWidth: 240 }}
                  data-testid="revenue-search"
                />
              </div>
            </div>

            <div className="admin-table admin-table-scroll">
              <div className="admin-row admin-row-payments head">
                <span>주문</span><span>회원</span><span>상품</span><span>금액</span><span>상태</span><span>일시</span><span>관리</span>
              </div>
              {data.payments.map((payment) => (
                <div className="admin-row admin-row-payments" key={payment.id} data-testid={`payment-row-${payment.orderId}`}>
                  <span className="small">{payment.orderId}</span>
                  <span className="small">
                    {payment.memberEmail ?? "게스트"}
                    {payment.memberName && <em className="small muted">{payment.memberName}</em>}
                  </span>
                  <span className="small">
                    {payment.itemName}
                    <em className="small muted">{payment.itemKind === "plan" ? "요금제" : "크레딧"}</em>
                  </span>
                  <span>{won(payment.amountKrw)}</span>
                  <span>
                    <span
                      className={`chip ${
                        payment.status === "paid"
                          ? "chip-approved"
                          : payment.status === "failed"
                            ? "chip-block"
                            : payment.status === "refunded"
                              ? "chip-review"
                              : "chip-draft"
                      }`}
                    >
                      {PAYMENT_STATUS_LABEL[payment.status]}
                    </span>
                    {payment.failureReason && <em className="small muted">{payment.failureReason.slice(0, 60)}</em>}
                  </span>
                  <span className="small muted">{shortDateTime(payment.paidAt ?? payment.createdAt)}</span>
                  <span className="admin-actions">
                    {payment.status === "paid" && (
                      <button
                        type="button"
                        className="btn btn-small btn-danger"
                        onClick={() =>
                          setRefundTarget({
                            id: payment.id,
                            orderId: payment.orderId,
                            amountKrw: payment.amountKrw,
                            itemName: payment.itemName,
                          })
                        }
                        data-testid={`payment-refund-${payment.orderId}`}
                      >
                        환불
                      </button>
                    )}
                    {payment.status === "pending" && (
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          setRefundTarget({
                            id: payment.id,
                            orderId: payment.orderId,
                            amountKrw: payment.amountKrw,
                            itemName: payment.itemName,
                          })
                        }
                        data-testid={`payment-cancel-${payment.orderId}`}
                      >
                        주문 취소
                      </button>
                    )}
                    {payment.status === "refunded" && <span className="small muted">환불 완료</span>}
                  </span>
                </div>
              ))}
              {data.payments.length === 0 && <p className="muted small">조건에 맞는 결제 내역이 없습니다.</p>}
            </div>
          </section>
        </>
      )}

      {refundTarget && (
        <div className="admin-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="refund-title">
          <div className="admin-dialog card stack">
            <h3 id="refund-title" style={{ margin: 0 }}>환불 처리 확인</h3>
            <p className="small" style={{ margin: 0 }}>
              <strong>{refundTarget.itemName}</strong> · {won(refundTarget.amountKrw)} · 주문 {refundTarget.orderId}
            </p>
            <div className="notice notice-warn small">
              환불하면 결제 상태가 환불로 바뀌고, 지급된 크레딧(또는 요금제)은 회수됩니다. 이 작업은 되돌릴 수 없습니다.
              PG가 연동되지 않은 경우 실제 카드사 환불은 일어나지 않고 기록만 남습니다.
            </div>
            <label className="field">
              <span>환불 사유</span>
              <input
                type="text"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                placeholder="예: 고객 요청 · 중복 결제"
                data-testid="refund-reason"
              />
            </label>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={() => setRefundTarget(null)} disabled={busy}>
                취소
              </button>
              <button type="button" className="btn btn-danger" onClick={refund} disabled={busy} data-testid="refund-confirm">
                {busy ? "처리 중…" : "환불 처리"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
