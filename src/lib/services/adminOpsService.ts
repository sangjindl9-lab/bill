import { randomUUID } from "node:crypto";
import { clearPlanTerm, currentPlanId } from "@/lib/plans/term";
import fs from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";
import { CREDIT_PACKS, type PlanId } from "@/lib/domain/phase23";
import {
  REVENUE_PERIOD_LABEL,
  type RevenuePeriod,
} from "@/lib/domain/adminOps";
import { nicepayApiBase, nicepayBasicAuth, readPgConfig } from "@/lib/services/paymentService";
import { readOpsSettings } from "@/lib/services/opsService";
import type { Payment, PaymentStatus } from "@/lib/domain/payments";
import type { AiRunRecord, Repositories } from "@/lib/repositories";
import { badRequest, conflict, notFound } from "@/lib/security/errors";

/**
 * 관리자 관제 — 매출·결제, AI 사용량·원가, 시스템 상태.
 * 모든 날짜 버킷은 한국 시간(Asia/Seoul) 기준이다. 서버가 UTC 로 돌아도 화면 숫자가 하루 밀리지 않게 한다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function kstDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time + KST_OFFSET_MS) : null;
}

export function kstDayKey(iso: string): string | null {
  const date = kstDate(iso);
  return date ? date.toISOString().slice(0, 10) : null;
}

/** KST 기준 하루의 시작을 UTC ISO 로 돌려준다. */
function kstDayStartIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + KST_OFFSET_MS);
  const startUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(startUtc - KST_OFFSET_MS).toISOString();
}

function kstMonthStartIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + KST_OFFSET_MS);
  const startUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return new Date(startUtc - KST_OFFSET_MS).toISOString();
}

function kstWeekStartIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + KST_OFFSET_MS);
  const day = shifted.getUTCDay(); // 0=일
  const diff = day === 0 ? 6 : day - 1; // 월요일 시작
  const startUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - diff);
  return new Date(startUtc - KST_OFFSET_MS).toISOString();
}

export function periodStart(period: RevenuePeriod, now = new Date()): string | null {
  if (period === "today") return kstDayStartIso(now);
  if (period === "week") return kstWeekStartIso(now);
  if (period === "month") return kstMonthStartIso(now);
  return null;
}

/** 최근 N일(오늘 포함) KST 날짜 키 목록 */
export function lastDays(count: number, now = new Date()): string[] {
  const base = new Date(now.getTime() + KST_OFFSET_MS);
  const days: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() - offset));
    days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

interface DailyPoint {
  day: string;
  raw: number;
  refund: number;
  net: number;
  count: number;
}

function emptyDaily(day: string): DailyPoint {
  return { day, raw: 0, refund: 0, net: 0, count: 0 };
}

/* ─────────────────────────── 매출 · 결제 ─────────────────────────── */

export interface PaymentRow extends Payment {
  memberName: string | null;
  memberEmail: string | null;
}

export interface RevenuePlanShare {
  itemId: string;
  itemName: string;
  count: number;
  amountKrw: number;
  percent: number;
}

export interface RevenueSummary {
  period: RevenuePeriod;
  periodLabel: string;
  from: string | null;
  to: string;
  grossKrw: number;
  refundKrw: number;
  netKrw: number;
  paidCount: number;
  refundCount: number;
  pendingCount: number;
  failedCount: number;
  averageKrw: number;
  byPlan: RevenuePlanShare[];
  daily: DailyPoint[];
  payments: PaymentRow[];
  counts: { all: number; paid: number; pending: number; failed: number; refunded: number };
}

function memberMap(repos: Repositories): Map<string, { name: string; email: string }> {
  return new Map(repos.users.list().map((user) => [user.ownerKey, { name: user.name, email: user.email }]));
}

function decorate(payment: Payment, members: Map<string, { name: string; email: string }>): PaymentRow {
  const member = members.get(payment.ownerKey) ?? null;
  return { ...payment, memberName: member?.name ?? null, memberEmail: member?.email ?? null };
}

export interface RevenueQuery {
  period?: RevenuePeriod;
  status?: PaymentStatus | "all";
  q?: string;
  limit?: number;
}

export function revenueSummary(repos: Repositories, query: RevenueQuery = {}, now = new Date()): RevenueSummary {
  const period: RevenuePeriod = query.period ?? "month";
  const from = periodStart(period, now);
  const status = query.status ?? "all";
  const keyword = (query.q ?? "").trim().toLowerCase();
  const members = memberMap(repos);
  const all = repos.payments.listAll(2000).map((payment) => decorate(payment, members));

  const inPeriod = (payment: Payment) => (from ? payment.createdAt >= from || (payment.paidAt ?? "") >= from : true);
  const scope = all.filter(inPeriod);

  const paidInScope = scope.filter((payment) => payment.status === "paid");
  const refundedInScope = scope.filter((payment) => payment.status === "refunded");
  const grossKrw = paidInScope.reduce((sum, payment) => sum + payment.amountKrw, 0);
  // 환불액은 환불 처리 시각 기준으로 잡는다(결제 시각과 다를 수 있음).
  const refundKrw = all
    .filter((payment) => payment.status === "refunded")
    .filter((payment) => {
      if (!from) return true;
      const at = payment.refundedAt ?? payment.paidAt ?? payment.createdAt;
      return at >= from;
    })
    .reduce((sum, payment) => sum + payment.amountKrw, 0);

  const shareMap = new Map<string, RevenuePlanShare>();
  for (const payment of paidInScope) {
    const key = payment.itemId;
    const current = shareMap.get(key) ?? {
      itemId: key,
      itemName: payment.itemName,
      count: 0,
      amountKrw: 0,
      percent: 0,
    };
    current.count += 1;
    current.amountKrw += payment.amountKrw;
    shareMap.set(key, current);
  }
  const byPlan = [...shareMap.values()]
    .sort((a, b) => b.amountKrw - a.amountKrw)
    .map((row) => ({ ...row, percent: grossKrw > 0 ? Math.round((row.amountKrw / grossKrw) * 100) : 0 }));

  const days = lastDays(14, now);
  const daily = new Map(days.map((day) => [day, emptyDaily(day)]));
  for (const payment of all) {
    if (payment.status === "paid" && payment.paidAt) {
      const key = kstDayKey(payment.paidAt);
      const bucket = key ? daily.get(key) : null;
      if (bucket) {
        bucket.raw += payment.amountKrw;
        bucket.count += 1;
      }
    }
    if (payment.status === "refunded") {
      const key = kstDayKey(payment.refundedAt ?? payment.paidAt ?? payment.createdAt);
      const bucket = key ? daily.get(key) : null;
      if (bucket) bucket.refund += payment.amountKrw;
    }
  }
  for (const bucket of daily.values()) bucket.net = bucket.raw - bucket.refund;

  const filtered = scope
    .filter((payment) => (status === "all" ? true : payment.status === status))
    .filter((payment) => {
      if (!keyword) return true;
      return (
        payment.orderId.toLowerCase().includes(keyword) ||
        payment.itemName.toLowerCase().includes(keyword) ||
        (payment.memberEmail ?? "").toLowerCase().includes(keyword) ||
        (payment.memberName ?? "").toLowerCase().includes(keyword)
      );
    })
    .slice(0, Math.max(1, Math.min(500, query.limit ?? 100)));

  const counts = {
    all: scope.length,
    paid: scope.filter((payment) => payment.status === "paid").length,
    pending: scope.filter((payment) => payment.status === "pending").length,
    failed: scope.filter((payment) => payment.status === "failed").length,
    refunded: refundedInScope.length,
  };

  return {
    period,
    periodLabel: REVENUE_PERIOD_LABEL[period],
    from,
    to: now.toISOString(),
    grossKrw,
    refundKrw,
    netKrw: grossKrw - refundKrw,
    paidCount: paidInScope.length,
    refundCount: refundedInScope.length,
    pendingCount: counts.pending,
    failedCount: counts.failed,
    averageKrw: paidInScope.length > 0 ? Math.round(grossKrw / paidInScope.length) : 0,
    byPlan,
    daily: [...daily.values()],
    payments: filtered,
    counts,
  };
}

/* ─────────────────────────── 환불 · 취소 ─────────────────────────── */

export interface RefundResult {
  payment: Payment;
  creditRevoked: number;
  planRevoked: string | null;
  /** not_configured: PG 미연동이라 실제 카드사 환불은 일어나지 않음 */
  pgCancel: "not_configured" | "ok" | "failed" | "skipped";
  message: string;
}

export async function refundPayment(
  repos: Repositories,
  input: { paymentId: string; reason?: string },
  options: { cancelWithPg?: boolean } = {},
): Promise<RefundResult> {
  const payment = repos.payments.get(input.paymentId);
  if (!payment) throw notFound("결제를 찾을 수 없습니다.");
  if (payment.status === "refunded") throw conflict("이미 환불 처리된 결제입니다.", "already_refunded");

  const reason = (input.reason ?? "").trim().slice(0, 200) || "관리자 환불";

  // 대기 주문은 결제가 일어나지 않았으므로 '취소'로 정리한다.
  if (payment.status === "pending") {
    repos.payments.update(payment.id, {
      status: "failed",
      failureReason: `관리자가 취소: ${reason}`,
      refundedAt: new Date().toISOString(),
      refundReason: reason,
    });
    logAdminAction(repos, payment, "payment_cancel", reason);
    return {
      payment: repos.payments.get(payment.id) as Payment,
      creditRevoked: 0,
      planRevoked: null,
      pgCancel: "skipped",
      message: "대기 주문을 취소로 정리했습니다. 결제 승인이 없었으므로 지급된 크레딧은 없습니다.",
    };
  }

  if (payment.status !== "paid") throw conflict("결제 완료 상태가 아니라 환불할 수 없습니다.", "not_paid");

  const pg = readPgConfig(repos);
  let pgCancel: RefundResult["pgCancel"] = "not_configured";
  if (options.cancelWithPg && pg.clientKey && pg.secretKey) {
    const cancelled = await cancelWithProvider(pg, payment, reason);
    if (!cancelled.ok) throw conflict(`PG 환불 요청이 실패했습니다: ${cancelled.reason}`, "pg_refund_failed");
    pgCancel = "ok";
  } else if (pg.clientKey && pg.secretKey) {
    pgCancel = "skipped";
  }

  let creditRevoked = 0;
  let planRevoked: string | null = null;
  if (payment.itemKind === "credit") {
    const pack = CREDIT_PACKS.find((item) => item.id === payment.itemId);
    const current = Number(repos.settings.get(`credit-bonus:${payment.ownerKey}`) ?? 0) || 0;
    const next = Math.max(0, current - (pack?.count ?? 0));
    creditRevoked = current - next;
    repos.settings.set(`credit-bonus:${payment.ownerKey}`, String(next));
  } else {
    const currentPlan = currentPlanId(repos, payment.ownerKey) as PlanId;
    if (currentPlan === payment.itemId) {
      repos.settings.set(`plan:${payment.ownerKey}`, "free");
      clearPlanTerm(repos, payment.ownerKey);
      planRevoked = currentPlan;
    }
  }

  repos.payments.update(payment.id, {
    status: "refunded",
    refundedAt: new Date().toISOString(),
    refundReason: reason,
    failureReason: payment.failureReason,
  });
  logAdminAction(repos, payment, "payment_refund", reason);

  // 회원에게 알림 (앱 알림 벨)
  const member = repos.users.findByOwnerKey(payment.ownerKey);
  if (member) {
    repos.notifications.insert({
      id: randomUUID(),
      ownerKey: payment.ownerKey,
      projectId: null,
      kind: "billing",
      title: "결제가 환불되었습니다",
      body: `${payment.itemName} ${payment.amountKrw.toLocaleString("ko-KR")}원이 환불 처리되었습니다.${creditRevoked > 0 ? ` 지급 크레딧 ${creditRevoked}건이 회수되었습니다.` : ""}`,
      link: "/plans",
      read: false,
      createdAt: new Date().toISOString(),
    });
  }

  const parts = [`${payment.amountKrw.toLocaleString("ko-KR")}원을 환불 처리했습니다.`];
  if (creditRevoked > 0) parts.push(`지급 크레딧 ${creditRevoked}건을 회수했습니다.`);
  if (planRevoked) parts.push(`요금제를 무료로 되돌렸습니다.`);
  if (pgCancel === "not_configured") parts.push("PG가 연동되지 않아 실제 카드사 환불은 이루어지지 않았습니다(기록만 남김).");
  if (pgCancel === "skipped") parts.push("PG 취소는 요청하지 않았습니다(수동 환불 기록).");

  return {
    payment: repos.payments.get(payment.id) as Payment,
    creditRevoked,
    planRevoked,
    pgCancel,
    message: parts.join(" "),
  };
}

async function cancelWithProvider(
  pg: ReturnType<typeof readPgConfig>,
  payment: Payment,
  reason: string,
): Promise<{ ok: boolean; reason?: string }> {
  try {
    if (pg.provider === "nicepay") {
      if (!payment.paymentKey) return { ok: false, reason: "거래 ID(tid)가 없습니다." };
      const response = await fetch(
        `${nicepayApiBase(pg.mode)}/v1/payments/${encodeURIComponent(payment.paymentKey)}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: nicepayBasicAuth(pg.clientKey, pg.secretKey),
            "Content-Type": "application/json;charset=utf-8",
          },
          body: JSON.stringify({ reason: reason.slice(0, 100), orderId: payment.orderId }),
          signal: AbortSignal.timeout(20_000),
        },
      );
      const body = (await response.json().catch(() => ({}))) as { resultCode?: string; resultMsg?: string };
      if (!response.ok || body.resultCode !== "0000") {
        return {
          ok: false,
          reason: `${body.resultMsg ?? "나이스페이먼츠 취소 실패"}${body.resultCode ? ` (${body.resultCode})` : ` (HTTP ${response.status})`}`,
        };
      }
      return { ok: true };
    }
    if (pg.provider === "toss") {
      if (!payment.paymentKey) return { ok: false, reason: "paymentKey 가 없습니다." };
      const response = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(payment.paymentKey)}/cancel`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${pg.secretKey}:`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cancelReason: reason }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        return { ok: false, reason: body.message ?? `HTTP ${response.status}` };
      }
      return { ok: true };
    }
    if (!payment.paymentKey) return { ok: false, reason: "결제 ID 가 없습니다." };
    const response = await fetch(`https://api.portone.io/payments/${encodeURIComponent(payment.paymentKey)}/cancel`, {
      method: "POST",
      headers: { Authorization: `PortOne ${pg.secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      return { ok: false, reason: body.message ?? `HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "PG 요청 실패" };
  }
}

function logAdminAction(repos: Repositories, payment: Payment, action: string, reason: string): void {
  repos.approvals.insert({
    id: randomUUID(),
    projectId: null,
    ownerKey: payment.ownerKey,
    actor: `관리자(${config.adminId})`,
    role: "admin",
    action: action as "payment_refund" | "payment_cancel",
    detail: JSON.stringify({ orderId: payment.orderId, amountKrw: payment.amountKrw, reason }),
    createdAt: new Date().toISOString(),
  });
}

/* ─────────────────────────── AI 사용량 ─────────────────────────── */

export interface ApiUsageFilter {
  status?: AiRunRecord["status"] | "all";
  provider?: string;
  model?: string;
  limit?: number;
}

export interface ApiUsageRow {
  id: string;
  createdAt: string;
  kind: string;
  memberName: string | null;
  memberEmail: string | null;
  projectId: string | null;
  projectTitle: string | null;
  provider: string;
  model: string | null;
  status: AiRunRecord["status"];
  durationMs: number;
  chargedKrw: number;
  error: string | null;
}

export interface ApiUsageView {
  month: string;
  monthCalls: number;
  monthCostKrw: number;
  monthSucceeded: number;
  monthFailed: number;
  todayCalls: number;
  todayCostKrw: number;
  allCalls: number;
  allCostKrw: number;
  avgMs: number;
  successRate: number;
  breakdown: {
    provider: string;
    model: string | null;
    runs: number;
    succeeded: number;
    failed: number;
    chargedKrw: number;
    avgMs: number;
    successRate: number;
  }[];
  daily: { day: string; calls: number; costKrw: number; failed: number }[];
  logs: ApiUsageRow[];
  providers: { openai: string[]; gemini: string[]; anthropic: string[] };
}

export function apiUsageView(repos: Repositories, filter: ApiUsageFilter = {}, now = new Date()): ApiUsageView {
  const monthStart = kstMonthStartIso(now);
  const todayStart = kstDayStartIso(now);
  const month = kstDayKey(monthStart)?.slice(0, 7) ?? now.toISOString().slice(0, 7);
  const days = lastDays(14, now);
  const series = new Map(days.map((day) => [day, { day, calls: 0, costKrw: 0, failed: 0 }]));
  for (const point of repos.aiRuns.dailySeries(monthStart)) {
    const bucket = series.get(point.day);
    if (bucket) {
      bucket.calls += point.runs;
      bucket.costKrw += point.chargedKrw;
      bucket.failed += point.failed;
    }
  }

  const breakdown = repos.aiRuns.breakdownSince(monthStart).map((row) => ({
    ...row,
    successRate: row.runs > 0 ? Math.round((row.succeeded / row.runs) * 100) : 0,
  }));

  const members = memberMap(repos);
  const projectCache = new Map<string, { title: string; ownerKey: string } | null>();
  const projectInfo = (projectId: string) => {
    if (!projectCache.has(projectId)) {
      const project = repos.projects.get(projectId);
      projectCache.set(projectId, project ? { title: project.title, ownerKey: project.ownerKey } : null);
    }
    return projectCache.get(projectId) ?? null;
  };

  const runs = repos.aiRuns.listRecent(filter.limit ?? 100, {
    status: filter.status && filter.status !== "all" ? filter.status : undefined,
    provider: filter.provider || undefined,
    model: filter.model || undefined,
  });

  const logs: ApiUsageRow[] = runs.map((run) => {
    const project = projectInfo(run.projectId);
    const member = project ? members.get(project.ownerKey) ?? null : null;
    return {
      id: run.id,
      createdAt: run.createdAt,
      kind: run.kind,
      memberName: member?.name ?? null,
      memberEmail: member?.email ?? null,
      projectId: run.projectId,
      projectTitle: project?.title ?? null,
      provider: run.provider,
      model: run.model,
      status: run.status,
      durationMs: run.durationMs,
      chargedKrw: run.chargedKrw,
      error: run.error,
    };
  });

  const monthSeries = repos.aiRuns.dailySeries(monthStart);
  const monthCalls = monthSeries.reduce((sum, row) => sum + row.runs, 0);
  const monthSucceeded = monthSeries.reduce((sum, row) => sum + row.succeeded, 0);
  const monthFailed = monthSeries.reduce((sum, row) => sum + row.failed, 0);
  const weightedMs = monthSeries.reduce((sum, row) => sum + row.avgMs * row.runs, 0);

  return {
    month,
    monthCalls,
    monthCostKrw: repos.aiRuns.sumChargedSince(monthStart),
    monthSucceeded,
    monthFailed,
    todayCalls: repos.aiRuns.countSince(todayStart),
    todayCostKrw: repos.aiRuns.sumChargedSince(todayStart),
    allCalls: repos.aiRuns.countAll(),
    allCostKrw: repos.aiRuns.sumChargedSince("0000-01-01"),
    avgMs: monthCalls > 0 ? Math.round(weightedMs / monthCalls) : 0,
    successRate: monthCalls > 0 ? Math.round((monthSucceeded / monthCalls) * 100) : 0,
    breakdown,
    daily: [...series.values()],
    logs,
    providers: {
      openai: ["gpt-image-2", config.openaiTextModel],
      gemini: [config.geminiImageModel, config.geminiTextModel],
      anthropic: [config.aiModel],
    },
  };
}

/* ─────────────────────────── 대시보드 ─────────────────────────── */

export interface DashboardView {
  kpi: {
    revenueTodayKrw: number;
    revenueMonthKrw: number;
    revenueTotalKrw: number;
    refundMonthKrw: number;
    paidMonthCount: number;
    refundMonthCount: number;
    aiCallsMonth: number;
    aiCostMonthKrw: number;
    aiCallsToday: number;
    monthlyBudgetKrw: number;
    budgetPercent: number;
    activeMembers: number;
    totalMembers: number;
    totalProjects: number;
    projectsMonth: number;
  };
  revenueDaily: { day: string; raw: number; refund: number; net: number; count: number }[];
  aiDaily: { day: string; calls: number; costKrw: number; failed: number }[];
  breakdown: ApiUsageView["breakdown"];
  recentProjects: { id: string; title: string; memberEmail: string | null; status: string; createdAt: string }[];
  recentPayments: PaymentRow[];
  recentErrors: {
    id: string;
    kind: string;
    provider: string;
    model: string | null;
    status: AiRunRecord["status"];
    error: string | null;
    createdAt: string;
  }[];
}

export function dashboardView(repos: Repositories, now = new Date()): DashboardView {
  const revenue = revenueSummary(repos, { period: "month", limit: 6 }, now);
  const todayRevenue = revenueSummary(repos, { period: "today", limit: 1 }, now);
  const allRevenue = revenueSummary(repos, { period: "all", limit: 1 }, now);
  const ai = apiUsageView(repos, { limit: 1 }, now);
  const ops = readOpsSettings(repos);
  const users = repos.users.list();

  const allProjects = users.flatMap((user) => repos.projects.listByOwner(user.ownerKey));
  const projectMonthStart = kstMonthStartIso(now);
  const recentProjects = [...allProjects]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 8)
    .map((project) => {
      const member = users.find((user) => user.ownerKey === project.ownerKey);
      return {
        id: project.id,
        title: project.title,
        memberEmail: member?.email ?? null,
        status: project.status,
        createdAt: project.createdAt,
      };
    });

  const recentErrors = repos.aiRuns
    .listRecent(200)
    .filter((run) => run.status === "failed" || run.status === "budget_exceeded" || run.status === "unknown_outcome")
    .slice(0, 6)
    .map((run) => ({
      id: run.id,
      kind: run.kind,
      provider: run.provider,
      model: run.model,
      status: run.status,
      error: run.error,
      createdAt: run.createdAt,
    }));

  return {
    kpi: {
      revenueTodayKrw: todayRevenue.grossKrw,
      revenueMonthKrw: revenue.grossKrw,
      revenueTotalKrw: allRevenue.grossKrw,
      refundMonthKrw: revenue.refundKrw,
      paidMonthCount: revenue.paidCount,
      refundMonthCount: revenue.refundCount,
      aiCallsMonth: ai.monthCalls,
      aiCostMonthKrw: ai.monthCostKrw,
      aiCallsToday: ai.todayCalls,
      monthlyBudgetKrw: opsBudget(repos),
      budgetPercent: opsBudgetPercent(repos, ai.monthCostKrw),
      activeMembers: users.filter((user) => user.status === "active").length,
      totalMembers: users.length,
      totalProjects: allProjects.length,
      projectsMonth: allProjects.filter((project) => project.createdAt >= projectMonthStart).length,
    },
    revenueDaily: revenue.daily,
    aiDaily: ai.daily,
    breakdown: ai.breakdown,
    recentProjects,
    recentPayments: revenue.payments,
    recentErrors,
  };
}

function opsBudget(repos: Repositories): number {
  // 순환 참조를 피하려고 문자열 키로 읽는다(opsService 와 같은 키).
  const raw = repos.settings.get("ops:ai");
  if (!raw) return config.monthlyBudgetKrw;
  try {
    const parsed = JSON.parse(raw) as { monthlyBudgetKrw?: number };
    return typeof parsed.monthlyBudgetKrw === "number" && Number.isFinite(parsed.monthlyBudgetKrw)
      ? parsed.monthlyBudgetKrw
      : config.monthlyBudgetKrw;
  } catch {
    return config.monthlyBudgetKrw;
  }
}

function opsBudgetPercent(repos: Repositories, spent: number): number {
  const budget = opsBudget(repos);
  if (budget <= 0) return 0;
  return Math.min(100, Math.round((spent / budget) * 100));
}

/* ─────────────────────────── 시스템 상태 ─────────────────────────── */

function directoryStats(dir: string, depth = 0): { files: number; bytes: number } {
  if (depth > 4) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { files: 0, bytes: 0 };
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = directoryStats(full, depth + 1);
      files += nested.files;
      bytes += nested.bytes;
    } else if (entry.isFile()) {
      files += 1;
      try {
        bytes += fs.statSync(full).size;
      } catch {
        // 읽을 수 없는 파일은 크기에서 뺀다.
      }
    }
  }
  return { files, bytes };
}

export interface SystemStatus {
  dbPath: string;
  dbBytes: number;
  walBytes: number;
  storageFiles: number;
  storageBytes: number;
  projects: number;
  members: number;
  payments: number;
  aiRuns: number;
  uptimeSec: number;
  nodeVersion: string;
  aiMode: string;
  adminId: string;
  customAdminPassword: boolean;
  dataDir: string;
}

export function systemStatus(repos: Repositories): SystemStatus {
  const dbBytes = safeSize(config.dbPath);
  const walBytes = safeSize(`${config.dbPath}-wal`);
  const storage = directoryStats(config.storageDir);
  return {
    dbPath: config.dbPath,
    dbBytes,
    walBytes,
    storageFiles: storage.files,
    storageBytes: storage.bytes,
    projects: repos.users.list().reduce((sum, user) => sum + repos.projects.listByOwner(user.ownerKey).length, 0),
    members: repos.users.list().length,
    payments: repos.payments.listAll(5000).length,
    aiRuns: repos.aiRuns.countAll(),
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    aiMode: config.aiMode,
    adminId: config.adminId,
    customAdminPassword: Boolean(repos.settings.get("admin:password-hash")),
    dataDir: config.dataDir,
  };
}

function safeSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/* ─────────────────────────── CSV ─────────────────────────── */

const PAYMENT_STATUS_KO: Record<PaymentStatus, string> = {
  pending: "대기",
  paid: "완료",
  failed: "실패",
  refunded: "환불",
};

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function paymentsCsv(repos: Repositories, query: RevenueQuery, now = new Date()): string {
  const summary = revenueSummary(repos, { ...query, limit: 500 }, now);
  const header = ["주문번호", "회원", "이메일", "상품", "종류", "금액(원)", "상태", "결제수단", "주문일시", "결제일시", "환불일시", "환불사유"];
  const lines = [header.map(csvCell).join(",")];
  for (const payment of summary.payments) {
    lines.push(
      [
        payment.orderId,
        payment.memberName ?? "게스트",
        payment.memberEmail ?? "",
        payment.itemName,
        payment.itemKind === "plan" ? "요금제" : "크레딧",
        payment.amountKrw,
        PAYMENT_STATUS_KO[payment.status],
        payment.provider,
        payment.createdAt,
        payment.paidAt ?? "",
        payment.refundedAt ?? "",
        payment.refundReason ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function validatePeriod(value: string | null): RevenuePeriod {
  if (value === "today" || value === "week" || value === "month" || value === "all") return value;
  return "month";
}

export function parsePaymentStatus(value: string | null): PaymentStatus | "all" {
  if (value === "paid" || value === "pending" || value === "failed" || value === "refunded") return value;
  return "all";
}

export function assertPaymentId(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw badRequest("결제 ID가 필요합니다.");
  return value.trim();
}
