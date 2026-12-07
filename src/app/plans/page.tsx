"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { PlanDefinition } from "@/lib/domain/phase23";

interface PlanResponse {
  plans: PlanDefinition[];
  currentPlan: PlanDefinition;
  usage: {
    month: string;
    projects: number;
    limit: number;
    remaining: number;
    percent: number;
    outputs: number;
    batchRows: number;
    aiSpentKrw: number;
  };
  billing: { enabled: boolean; message: string; overagePolicy: string };
}

export default function PlansPage() {
  const [data, setData] = useState<PlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<PlanResponse>("/api/plans")
      .then(setData)
      .catch((err: Error) => setError(err instanceof ApiError ? err.message : "요금제 정보를 불러오지 못했습니다."));
  }, []);

  return (
    <div className="stack" data-testid="plans-page">
      <div className="page-head">
        <div>
          <h1>요금제 · 사용량</h1>
          <p className="muted">월 포함 건수와 이번 달 사용량을 비교합니다. 결제(PG)는 연동하지 않았고 자동 초과 결제도 없습니다.</p>
        </div>
      </div>

      {error && <div className="notice notice-danger">{error}</div>}

      {data && (
        <>
          <section className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>이번 달 사용량 ({data.usage.month})</h2>
              <span className="chip chip-approved">{data.currentPlan.name}</span>
            </div>
            <div className="progress" aria-label="사용량 진행률">
              <span style={{ width: `${data.usage.percent}%` }} />
            </div>
            <p className="small" data-testid="usage-summary">
              프로젝트 <strong>{data.usage.projects}</strong> / {data.usage.limit}건 · 남은 {data.usage.remaining}건 · 출력물 {data.usage.outputs}개 ·
              일괄 완료 {data.usage.batchRows}행 · AI 사용 {data.usage.aiSpentKrw.toLocaleString("ko-KR")}원
            </p>
            <p className="small muted">{data.billing.message}</p>
            <p className="small muted">{data.billing.overagePolicy}</p>
          </section>

          <section className="card stack">
            <h2 style={{ margin: 0 }}>플랜 비교</h2>
            <div className="export-grid">
              {data.plans.map((plan) => (
                <div className={`export-option ${plan.id === data.currentPlan.id ? "active" : ""}`} key={plan.id} data-testid={`plan-${plan.id}`}>
                  <div>
                    <strong>
                      {plan.name} {plan.id === data.currentPlan.id && <span className="chip chip-approved">현재</span>}
                    </strong>
                    <div className="small muted">
                      월 {plan.monthlyProjects}건 · {plan.priceKrw === 0 ? "무료" : `${plan.priceKrw.toLocaleString("ko-KR")}원/월`}
                      {plan.overageKrw ? ` · 초과 ${plan.overageKrw.toLocaleString("ko-KR")}원/건(사용자 확인 후)` : ""}
                    </div>
                    <ul className="small muted">
                      {plan.features.map((feature) => (
                        <li key={feature}>{feature}</li>
                      ))}
                    </ul>
                  </div>
                  <button type="button" className="btn btn-small" disabled title="결제 연동 전입니다">
                    {plan.id === data.currentPlan.id ? "사용 중" : "결제 연동 전"}
                  </button>
                </div>
              ))}
            </div>
            <div className="notice notice-warn small">
              실제 PG 결제·구독 활성화는 하지 않았습니다. {data.currentPlan.trialDays ? `무료 체험 ${data.currentPlan.trialDays}일 기준입니다.` : ""}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
