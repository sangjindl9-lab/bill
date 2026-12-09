"use client";

import type { DashboardView } from "@/lib/services/adminOpsService";
import { AreaLineChart, compactWon, GroupedBarChart, ShareBars } from "./charts";
import { PAYMENT_STATUS_LABEL } from "@/lib/domain/payments";
import { kindLabel, ms, num, providerLabel, shortDateTime, statusLabel, won } from "./format";

interface Stats {
  users: number;
  activeUsers: number;
  suspendedUsers: number;
  projects: number;
  projectsThisMonth: number;
  aiImagesThisMonth: number;
  aiCostKrw: number;
  monthlyBudgetKrw: number;
  budgetPercent: number;
  revenueKrw: number;
  payments: number;
}

export default function AdminDashboard({
  dashboard,
  stats,
  providerOrder,
  aiEnabled,
  budgetKrw,
}: {
  dashboard: DashboardView;
  stats: Stats;
  providerOrder: string;
  aiEnabled: boolean;
  budgetKrw: number;
}) {
  const { kpi } = dashboard;
  const labels = dashboard.revenueDaily.map((point) => point.day);
  const revenueSeries = [
    { label: "매출", values: dashboard.revenueDaily.map((point) => point.raw), color: "var(--primary)" },
    { label: "환불", values: dashboard.revenueDaily.map((point) => point.refund), color: "var(--danger)" },
  ];
  const aiLabels = dashboard.aiDaily.map((point) => point.day);
  const aiCosts = dashboard.aiDaily.map((point) => point.costKrw);
  const callTotal = dashboard.breakdown.reduce((sum, row) => sum + row.runs, 0);
  const budget = kpi.monthlyBudgetKrw || budgetKrw;
  const budgetPercent = budget > 0 ? Math.min(100, Math.round((kpi.aiCostMonthKrw / budget) * 100)) : 0;

  return (
    <div className="stack" data-testid="admin-dashboard-panel">
      <div className="admin-kpi-grid">
        <div className="admin-kpi">
          <span>오늘 매출</span>
          <strong>{won(kpi.revenueTodayKrw)}</strong>
          <em>이번 달 {won(kpi.revenueMonthKrw)}</em>
        </div>
        <div className="admin-kpi">
          <span>누적 매출</span>
          <strong>{won(kpi.revenueTotalKrw)}</strong>
          <em>
            이번 달 결제 {num(kpi.paidMonthCount)}건 · 환불 {num(kpi.refundMonthCount)}건
          </em>
        </div>
        <div className="admin-kpi">
          <span>이번 달 AI 비용</span>
          <strong>{won(kpi.aiCostMonthKrw)}</strong>
          <em>
            호출 {num(kpi.aiCallsMonth)}건 · 오늘 {num(kpi.aiCallsToday)}건
          </em>
        </div>
        <div className="admin-kpi">
          <span>월 예산 소진율</span>
          <strong>{budget > 0 ? `${budgetPercent}%` : "미설정"}</strong>
          <em>{budget > 0 ? `상한 ${won(budget)}` : "관리자 · API·비용 관리에서 예산을 정하세요"}</em>
          <div className="admin-bar" aria-hidden="true">
            <i style={{ width: `${budgetPercent}%` }} />
          </div>
        </div>
        <div className="admin-kpi">
          <span>활성 회원</span>
          <strong>{num(kpi.activeMembers)}</strong>
          <em>
            전체 {num(kpi.totalMembers)}명 · 프로젝트 {num(kpi.totalProjects)}개(이번 달 {num(kpi.projectsMonth)})
          </em>
        </div>
        <div className="admin-kpi">
          <span>AI 운영 상태</span>
          <strong className="admin-kpi-state">
            <span className={`chip ${aiEnabled ? "chip-approved" : "chip-block"}`}>{aiEnabled ? "생성 ON" : "생성 OFF"}</span>
          </strong>
          <em>공급자 순서 {providerOrder === "auto" ? "자동(Gemini → OpenAI)" : providerOrder}</em>
        </div>
      </div>

      <div className="admin-chart-grid">
        <section className="card stack admin-chart-card" data-testid="admin-chart-revenue">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0 }}>최근 14일 매출·결제</h2>
            <span className="muted small">결제 완료 기준 · 환불은 환불 처리일 기준</span>
          </div>
          <GroupedBarChart
            labels={labels}
            series={revenueSeries}
            ariaLabel="최근 14일 매출과 환불 추이 막대 차트"
            emptyText="아직 결제 기록이 없습니다. PG 연동 후 결제가 발생하면 여기에 표시됩니다."
          />
          <div className="chart-legend">
            <span><i style={{ background: "var(--primary)" }} /> 매출</span>
            <span><i style={{ background: "var(--danger)" }} /> 환불</span>
            <span className="muted">합계 {compactWon(dashboard.revenueDaily.reduce((sum, point) => sum + point.raw, 0))}</span>
          </div>
        </section>

        <section className="card stack admin-chart-card" data-testid="admin-chart-ai">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0 }}>최근 14일 AI 호출·원가</h2>
            <span className="muted small">이번 달 {num(kpi.aiCallsMonth)}건 · 성공률 {num(
              dashboard.breakdown.reduce((sum, row) => sum + row.succeeded, 0) === 0 || callTotal === 0
                ? 0
                : Math.round(
                    (dashboard.breakdown.reduce((sum, row) => sum + row.succeeded, 0) / callTotal) * 100,
                  ),
            )}%</span>
          </div>
          <AreaLineChart
            labels={aiLabels}
            values={aiCosts}
            ariaLabel="최근 14일 AI 호출 원가 추이 선 차트"
            color="#4f46e5"
            emptyText="최근 14일 동안 AI 호출이 없었습니다."
          />
          <div className="chart-legend">
            <span><i style={{ background: "#4f46e5" }} /> 추정 원가(원)</span>
            <span className="muted">호출 {num(dashboard.aiDaily.reduce((sum, point) => sum + point.calls, 0))}건</span>
          </div>
        </section>
      </div>

      <div className="admin-chart-grid">
        <section className="card stack" data-testid="admin-provider-share">
          <h2 style={{ margin: 0 }}>공급자·모델별 사용 비중</h2>
          <p className="muted small" style={{ margin: 0 }}>이번 달 호출 건수 기준입니다. 실패율과 평균 응답 시간을 함께 봅니다.</p>
          <ShareBars
            rows={dashboard.breakdown.map((row) => ({
              label: `${providerLabel(row.provider)}${row.model ? ` · ${row.model}` : ""}`,
              sub: `${num(row.runs)}건 · 실패 ${num(row.failed)} · 평균 ${ms(row.avgMs)}`,
              value: row.chargedKrw,
              percent: callTotal > 0 ? Math.round((row.runs / callTotal) * 100) : 0,
              tone: row.provider === "openai" ? "accent" : "primary",
            }))}
          />
        </section>

        <section className="card stack" data-testid="admin-recent-errors">
          <h2 style={{ margin: 0 }}>최근 오류·확인 필요</h2>
          <div className="admin-mini-list">
            {dashboard.recentErrors.map((error) => (
              <div key={error.id} className="admin-mini-row">
                <span className={`chip ${error.status === "failed" ? "chip-block" : "chip-review"}`}>
                  {statusLabel(error.status)}
                </span>
                <span className="small">
                  {kindLabel(error.kind)} · {error.provider}
                  {error.model ? ` · ${error.model}` : ""}
                </span>
                <em className="small muted" title={error.error ?? undefined}>
                  {(error.error ?? "원인 미기록").slice(0, 110)}
                  {(error.error ?? "").length > 110 ? "…" : ""}
                </em>
              </div>
            ))}
            {dashboard.recentErrors.length === 0 && <p className="muted small">최근 실패한 AI 호출이 없습니다.</p>}
          </div>
        </section>
      </div>

      <div className="admin-chart-grid">
        <section className="card stack" data-testid="admin-recent-projects">
          <div className="row between">
            <h2 style={{ margin: 0 }}>최근 생성 프로젝트</h2>
            <a className="small" href="/projects">전체 보기</a>
          </div>
          <div className="admin-table">
            <div className="admin-row head admin-row-4">
              <span>상품</span><span>회원</span><span>상태</span><span>생성</span>
            </div>
            {dashboard.recentProjects.map((project) => (
              <div className="admin-row admin-row-4" key={project.id}>
                <span><a href={`/projects/${project.id}`}>{project.title}</a></span>
                <span className="small">{project.memberEmail ?? "게스트"}</span>
                <span className="small">{project.status}</span>
                <span className="small muted">{shortDateTime(project.createdAt)}</span>
              </div>
            ))}
            {dashboard.recentProjects.length === 0 && <p className="muted small">아직 프로젝트가 없습니다.</p>}
          </div>
        </section>

        <section className="card stack" data-testid="admin-recent-payments">
          <div className="row between">
            <h2 style={{ margin: 0 }}>최근 결제</h2>
            <span className="muted small">누적 {num(stats.payments)}건</span>
          </div>
          <div className="admin-mini-list">
            {dashboard.recentPayments.slice(0, 6).map((payment) => (
              <div key={payment.id} className="admin-mini-row">
                <strong className="small">{won(payment.amountKrw)}</strong>
                <span className="small">{payment.itemName}</span>
                <em className="small muted">
                  {payment.memberEmail ?? "게스트"} · {PAYMENT_STATUS_LABEL[payment.status]}
                </em>
              </div>
            ))}
            {dashboard.recentPayments.length === 0 && <p className="muted small">결제 내역이 없습니다.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
