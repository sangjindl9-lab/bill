"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { CreditPack, PlanDefinition } from "@/lib/domain/phase23";

interface PlanResponse {
  plans: PlanDefinition[];
  creditPacks: CreditPack[];
  creditRules: string[];
  currentPlan: PlanDefinition;
  usage: {
    month: string;
    projects: number;
    extraCredits?: number;
    limit: number;
    remaining: number;
    percent: number;
    outputs: number;
    batchRows: number;
    aiSpentKrw: number;
    bonus?: number;
  };
  billing: { enabled: boolean; message: string; overagePolicy: string };
  planExpiresAt?: string | null;
}

function won(value: number): string {
  return `${value.toLocaleString("ko-KR")}원`;
}

/** 월 요금을 포함 건수로 나눈 건당 단가 (원 단위 반올림) */
function unitPrice(plan: PlanDefinition): number | null {
  if (plan.priceKrw === 0 || plan.monthlyProjects === 0) return null;
  return Math.round(plan.priceKrw / plan.monthlyProjects);
}

export default function PlansPage() {
  const [data, setData] = useState<PlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [guest, setGuest] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<{ user: unknown | null }>("/api/auth/me")
      .then((auth) => setGuest(!auth.user))
      .catch(() => setGuest(true));
  }, []);

  useEffect(() => {
    apiFetch<PlanResponse>("/api/plans")
      .then(setData)
      .catch((err: Error) => setError(err instanceof ApiError ? err.message : "요금제 정보를 불러오지 못했습니다."));
  }, []);

  return (
    <div className="stack" data-testid="plans-page">
      <div className="page-head">
        <div>
          <h1>요금제</h1>
          <p className="muted">
            상품 사진 1~4장으로 AI 상세페이지를 만드는 기준입니다. 모든 금액은 부가세 포함이고, 언제든 해지할 수 있습니다.
            자동 결제는 없습니다.
          </p>
        </div>
      </div>

      {error && <div className="notice notice-danger">{error}</div>}

      {guest && (
        <div className="notice notice-info small" data-testid="plans-guest-notice">
          지금은 <strong>로그인하지 않은 상태</strong>입니다. 이메일 인증 또는 Google 로그인 후 무료 1건(미리보기·편집
          전용)을 체험할 수 있고, 유료 요금제로 전환하면 내보내기·다운로드가 열립니다. <a href="/login">로그인 · 회원가입</a>
        </div>
      )}

      {data && (
        <>
          <section className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>이번 달 사용량 ({data.usage.month})</h2>
              <span className="chip chip-approved">{guest ? "무료 체험(로그인 후)" : data.currentPlan.name}</span>
            </div>
            <div className="progress" aria-label="사용량 진행률">
              <span style={{ width: `${data.usage.percent}%` }} />
            </div>
            <p className="small" data-testid="usage-summary">
              {guest ? (
                <>로그인 후 무료 1건(미리보기·편집) · 출력물 {data.usage.outputs}개</>
              ) : (
                <>
                  사용 <strong>{data.usage.projects}</strong> / {data.usage.limit}건 · 남은 {data.usage.remaining}건
                  { (data.usage.extraCredits ?? 0) > 0 ? ` · 추가 컷 ${data.usage.extraCredits}장 포함` : ""} · 출력물{" "}
                  {data.usage.outputs}개 · 일괄 완료 {data.usage.batchRows}행
                </>
              )}
            </p>
            {!guest && data.planExpiresAt && (
              <p className="small" data-testid="plan-expires">
                {data.currentPlan.name} 요금제 이용 기간: <strong>{new Date(data.planExpiresAt).toLocaleDateString("ko-KR")}</strong>까지.
                자동으로 다시 결제되지 않으며, 기간이 끝나면 무료 플랜으로 돌아갑니다.
              </p>
            )}
            <p className="small muted">{data.billing.message}</p>
            <p className="small muted">{data.billing.overagePolicy}</p>
          </section>

          <section className="stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>플랜 비교</h2>
              <span className="small muted">월 기준 · 부가세 포함</span>
            </div>
            <p className="small muted" style={{ margin: 0 }} data-testid="plans-pg-note">
              결제는 카드(나이스페이먼츠)로 바로 진행됩니다. 결제 승인 전에는 크레딧이 늘지 않고, 승인되지 않은 주문은 대기로 남습니다.
            </p>
            <div className="plan-grid">
              {data.plans.map((plan) => {
                const unit = unitPrice(plan);
                const current = plan.id === data.currentPlan.id;
                return (
                  <article
                    className={`card stack plan-card ${plan.recommended ? "plan-card-featured" : ""} ${current ? "plan-card-current" : ""}`}
                    key={plan.id}
                    data-testid={`plan-${plan.id}`}
                  >
                    <div className="row between">
                      <strong className="plan-name">{plan.name}</strong>
                      <span className="row" style={{ gap: 4 }}>
                        {plan.recommended && <span className="chip chip-approved">추천</span>}
                        {current && <span className="chip chip-draft">현재</span>}
                      </span>
                    </div>
                    <div className="plan-price" data-testid={`plan-price-${plan.id}`}>
                      {plan.priceKrw === 0 ? "0원" : won(plan.priceKrw)}
                      <span className="plan-price-unit">/월</span>
                    </div>
                    <p className="small muted" style={{ margin: 0 }}>{plan.tagline}</p>
                    <p className="plan-meta" data-testid={`plan-meta-${plan.id}`}>
                      AI 상세페이지 <strong>월 {plan.monthlyProjects}건</strong>
                      {unit ? ` · 건당 약 ${won(unit)}` : " · 체험용"}
                    </p>
                    <ul className="plan-features small">
                      {plan.features.map((feature) => (
                        <li key={feature}>{feature}</li>
                      ))}
                    </ul>
                    {current || plan.priceKrw === 0 ? (
                      <button type="button" className="btn" disabled>
                        {current ? "사용 중" : "무료 체험"}
                      </button>
                    ) : (
                      <a
                        className={`btn ${plan.recommended ? "btn-primary" : ""}`}
                        href={`/checkout?kind=plan&id=${plan.id}`}
                        data-testid={`plan-cta-${plan.id}`}
                      >
                        이 요금제로 결제
                      </a>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <section className="card stack" data-testid="credit-policy">
            <h2 style={{ margin: 0 }}>크레딧 정책</h2>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {data.creditRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p className="small muted" style={{ margin: 0 }}>
              AI 이미지·GIF 생성에만 크레딧을 쓰고, 문구를 고치거나 내보내는 일은 몇 번을 해도 차감되지 않습니다(내보내기는 유료 요금제).
            </p>
          </section>

          <section className="card stack">
            <h2 style={{ margin: 0 }}>추가 충전</h2>
            <p className="small muted" style={{ margin: 0 }}>
              월 포함 건수를 다 쓴 뒤에도 이어서 만들 수 있습니다. 자동으로 결제되지 않고, 필요할 때 직접 충전합니다.
            </p>
            <div className="plan-grid">
              {data.creditPacks.map((pack) => (
                <div className="export-option" key={pack.id} data-testid={`credit-${pack.count}`}>
                  <div>
                    <strong>{pack.name}</strong>
                    <div className="small muted">
                      {won(pack.priceKrw)} · 건당 약 {won(Math.round(pack.priceKrw / pack.count))}
                    </div>
                  </div>
                  <a className="btn btn-small" href={`/checkout?kind=credit&id=${pack.id}`} data-testid={`credit-cta-${pack.count}`}>
                    충전하기
                  </a>
                </div>
              ))}
            </div>
          </section>

          <section className="card stack small muted">
            <h3 style={{ margin: 0 }}>알아 두세요</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>건수는 AI 상세페이지를 새로 만든 기준입니다. 텍스트·이미지 수정과 다시 내보내기는 횟수에 포함되지 않습니다.</li>
              <li>무료 체험은 1건이며 미리보기·편집 전용입니다. 내보내기·다운로드는 유료 요금제에서 열립니다. 같은 기기·IP에서는 1회만 제공됩니다.</li>
              <li>중간에 플랜을 바꿔도 남은 기간은 일할 계산 없이 다음 결제일부터 새 플랜이 적용됩니다.</li>
              <li>결제는 카드로 바로 진행되며, 결제일부터 30일 동안 이용할 수 있습니다. 자동 결제(정기 구독)는 없습니다.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
