import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { config, resetAiRuntimeOverride } from "@/lib/config";
import { AI_SETTINGS_KEY, OPS_SETTINGS_KEY } from "@/lib/domain/adminOps";
import { BudgetService } from "@/lib/ai/budget";
import { adminOverview, readCreditBonus, signup, verifyAdminCredentials } from "@/lib/services/authService";
import { applyPaidOrder, createOrder } from "@/lib/services/paymentService";
import {
  effectivePlans,
  assertAiQuota,
  maskedKeyStatus,
  publicOps,
  readAiOps,
  saveAiOps,
  saveOpsSettings,
  setAdminPassword,
  resetAdminPassword,
} from "@/lib/services/opsService";
import { apiUsageView, dashboardView, paymentsCsv, refundPayment, revenueSummary } from "@/lib/services/adminOpsService";
import { createProject } from "@/lib/services/projectService";
import type { AiRunRecord, Repositories } from "@/lib/repositories";
import { sampleImage, testContext } from "./helpers";

function uniqueEmail(label = "ops"): string {
  return `${label}-${randomUUID().slice(0, 8)}@example.com`;
}

function makeMember(repos: Repositories) {
  return signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });
}

async function projectFor(repos: Repositories, ownerKey: string) {
  const { storage } = testContext();
  return createProject(repos, storage, {
    ownerKey,
    title: `집계 상품 ${randomUUID().slice(0, 4)}`,
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [sampleImage()],
  });
}

/** 결제 완료 상태의 결제를 만든다. */
function paidOrder(repos: Repositories, ownerKey: string, userId: string, itemKind: "plan" | "credit", itemId: string) {
  const order = createOrder(repos, { ownerKey, userId, itemKind, itemId });
  const stored = repos.payments.getByOrderId(order.orderId);
  if (!stored) throw new Error("order missing");
  return applyPaidOrder(repos, stored);
}

function aiRun(
  repos: Repositories,
  input: {
    projectId: string;
    provider?: string;
    model?: string;
    status?: AiRunRecord["status"];
    chargedKrw?: number;
    durationMs?: number;
    createdAt?: string;
    kind?: AiRunRecord["kind"];
  },
) {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const status = input.status ?? "succeeded";
  const record: AiRunRecord = {
    id: randomUUID(),
    projectId: input.projectId,
    idempotencyKey: `test-${randomUUID()}`,
    kind: input.kind ?? "analyze",
    provider: input.provider ?? "gemini",
    model: input.model ?? "gemini-3.5-flash-lite",
    status,
    scope: null,
    estimatedKrw: input.chargedKrw ?? 20,
    chargedKrw: status === "failed" ? 0 : (input.chargedKrw ?? 20),
    result: null,
    error: status === "failed" ? "테스트 실패" : null,
    needsReview: false,
    durationMs: input.durationMs ?? 1200,
    createdAt,
    updatedAt: createdAt,
  };
  repos.aiRuns.insert(record);
  return record;
}

afterEach(() => {
  const { repos } = testContext();
  repos.settings.remove(AI_SETTINGS_KEY);
  repos.settings.remove(OPS_SETTINGS_KEY);
  repos.settings.remove("admin:password-hash");
  resetAiRuntimeOverride();
});

describe("매출·결제 통계", () => {
  it("완료 결제·환불·요금제 분포를 기간별로 집계한다", () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    paidOrder(repos, member.ownerKey, member.id, "plan", "starter");
    paidOrder(repos, member.ownerKey, member.id, "credit", "credit-10");
    createOrder(repos, { ownerKey: member.ownerKey, userId: member.id, itemKind: "credit", itemId: "credit-1" });

    const all = revenueSummary(repos, { period: "all" });
    expect(all.grossKrw).toBeGreaterThanOrEqual(19_900 + 19_000);
    expect(all.paidCount).toBeGreaterThanOrEqual(2);
    expect(all.pendingCount).toBeGreaterThanOrEqual(1);
    expect(all.byPlan.some((row) => row.itemId === "starter")).toBe(true);
    expect(all.averageKrw).toBeGreaterThan(0);

    const paid = revenueSummary(repos, { period: "all", status: "paid" });
    expect(paid.payments.every((payment) => payment.status === "paid")).toBe(true);

    const searched = revenueSummary(repos, { period: "all", q: member.email });
    expect(searched.payments.length).toBeGreaterThanOrEqual(2);
    expect(searched.payments[0].memberEmail).toBe(member.email);
  });

  it("관리자 환불은 상태·환불액에 반영되고, 크레딧은 회수된다", async () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    const order = paidOrder(repos, member.ownerKey, member.id, "credit", "credit-10");
    expect(readCreditBonus(repos, member.ownerKey)).toBe(10);

    const result = await refundPayment(repos, { paymentId: order.id, reason: "고객 요청" });
    expect(result.creditRevoked).toBe(10);
    expect(readCreditBonus(repos, member.ownerKey)).toBe(0);
    const saved = repos.payments.get(order.id)!;
    expect(saved.status).toBe("refunded");
    expect(saved.refundReason).toBe("고객 요청");
    expect(saved.refundedAt).toBeTruthy();

    const summary = revenueSummary(repos, { period: "all" });
    expect(summary.refundKrw).toBeGreaterThanOrEqual(order.amountKrw);
    expect(summary.refundCount).toBeGreaterThanOrEqual(1);

    // 회원 알림과 감사 로그가 남는다.
    const notifications = repos.notifications.list(member.ownerKey);
    expect(notifications.some((item) => item.kind === "billing")).toBe(true);
    const logs = repos.approvals.listByOwner(member.ownerKey);
    expect(logs.some((log) => log.action === "payment_refund")).toBe(true);

    await expect(refundPayment(repos, { paymentId: order.id })).rejects.toThrow(/이미 환불/);
  });

  it("요금제 환불은 현재 요금제를 무료로 되돌린다", async () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    const order = paidOrder(repos, member.ownerKey, member.id, "plan", "pro");
    expect(repos.settings.get(`plan:${member.ownerKey}`)).toBe("pro");

    const result = await refundPayment(repos, { paymentId: order.id, reason: "중복 결제" });
    expect(result.planRevoked).toBe("pro");
    expect(repos.settings.get(`plan:${member.ownerKey}`)).toBe("free");
  });

  it("대기 주문은 취소로 정리하고 크레딧을 건드리지 않는다", async () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    const order = createOrder(repos, { ownerKey: member.ownerKey, userId: member.id, itemKind: "credit", itemId: "credit-1" });
    const result = await refundPayment(repos, { paymentId: order.id, reason: "주문 실수" });
    expect(result.creditRevoked).toBe(0);
    expect(result.pgCancel).toBe("skipped");
    expect(repos.payments.get(order.id)?.status).toBe("failed");
  });

  it("CSV 내보내기는 헤더와 결제 행을 담는다", () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    paidOrder(repos, member.ownerKey, member.id, "plan", "starter");
    const csv = paymentsCsv(repos, { period: "all" });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("주문번호");
    expect(csv).toContain(member.email);
  });
});

describe("API 사용량·원가", () => {
  it("호출 로그에 회원·소요 시간·원가가 붙고 상태 필터가 동작한다", async () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    const project = await projectFor(repos, member.ownerKey);
    aiRun(repos, { projectId: project.id, chargedKrw: 20, durationMs: 900 });
    aiRun(repos, {
      projectId: project.id,
      provider: "openai",
      model: "gpt-image-2",
      chargedKrw: 250,
      durationMs: 4200,
      kind: "ai_image",
    });
    aiRun(repos, { projectId: project.id, provider: "openai", model: "gpt-image-2", status: "failed", kind: "ai_image" });

    const view = apiUsageView(repos, { limit: 50 });
    expect(view.monthCalls).toBeGreaterThanOrEqual(3);
    expect(view.monthCostKrw).toBeGreaterThanOrEqual(270);
    expect(view.breakdown.some((row) => row.provider === "openai" && row.model === "gpt-image-2")).toBe(true);
    expect(view.logs.some((log) => log.memberEmail === member.email)).toBe(true);
    expect(view.logs.find((log) => log.model === "gpt-image-2")?.durationMs).toBeGreaterThan(0);

    const failed = apiUsageView(repos, { status: "failed", limit: 50 });
    expect(failed.logs.length).toBeGreaterThanOrEqual(1);
    expect(failed.logs.every((log) => log.status === "failed")).toBe(true);

    const dashboard = dashboardView(repos);
    expect(dashboard.kpi.aiCallsMonth).toBeGreaterThanOrEqual(3);
    expect(dashboard.kpi.aiCostMonthKrw).toBeGreaterThanOrEqual(270);
  });
});

describe("AI 운영 설정·한도", () => {
  it("관리자 저장값이 예산·공급자 순서에 즉시 반영되고 키는 마스킹된다", () => {
    const { repos } = testContext();
    saveAiOps(repos, {
      enabled: true,
      providerOrder: "openai",
      monthlyBudgetKrw: 70_000,
      perUserDailyLimit: 3,
      openaiKey: "sk-test-1234567890abcdef",
    });
    const ops = readAiOps(repos);
    expect(ops.monthlyBudgetKrw).toBe(70_000);
    expect(ops.providerOrder).toBe("openai");
    expect(new BudgetService(repos).remainingKrw()).toBe(70_000);

    const keys = maskedKeyStatus(repos);
    expect(keys.openai.source).toBe("db");
    expect(keys.openai.masked).toContain("*");
    expect(keys.openai.masked).not.toContain("abcdef");

    // '-' 로 삭제하면 환경변수/없음으로 돌아간다.
    saveAiOps(repos, { openaiKey: "-" });
    expect(maskedKeyStatus(repos).openai.source).toBe(config.openaiKey ? "env" : "none");
  });

  it("일일 한도를 넘으면 외부 호출 전에 막는다", async () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    const project = await projectFor(repos, member.ownerKey);
    saveAiOps(repos, { enabled: true, perUserDailyLimit: 2 });
    aiRun(repos, { projectId: project.id });
    aiRun(repos, { projectId: project.id });
    expect(() => assertAiQuota(repos, member.ownerKey)).toThrow(/한도/);
    expect(() => assertAiQuota(repos, "other-owner")).not.toThrow();
  });

  it("AI 를 끄면 생성이 막힌다", () => {
    const { repos } = testContext();
    const member = makeMember(repos);
    saveAiOps(repos, { enabled: false });
    expect(() => assertAiQuota(repos, member.ownerKey)).toThrow(/꺼 두었습니다/);
  });
});

describe("운영 설정", () => {
  it("요금제 가격·포함 건수를 바꾸면 랜딩·결제·회원 관리가 같은 값을 쓴다", () => {
    const { repos } = testContext();
    saveOpsSettings(repos, {
      plans: { starter: { priceKrw: 24_900, monthlyProjects: 12 } },
      signupBonusProjects: 2,
      notice: { enabled: true, text: "12월 할인", link: "/plans", level: "warn" },
      maintenance: { enabled: true, message: "점검 중입니다" },
    });

    const plans = effectivePlans(repos);
    const starter = plans.find((plan) => plan.id === "starter")!;
    expect(starter.priceKrw).toBe(24_900);
    expect(starter.monthlyProjects).toBe(12);
    expect(starter.features.some((feature) => feature.includes("월 12건"))).toBe(true);

    const member = makeMember(repos);
    repos.settings.set(`plan:${member.ownerKey}`, "starter");
    const order = createOrder(repos, { ownerKey: member.ownerKey, userId: member.id, itemKind: "plan", itemId: "starter" });
    expect(order.amountKrw).toBe(24_900);

    const overview = adminOverview(repos);
    expect(overview.stats.monthlyBudgetKrw).toBe(readAiOps(repos).monthlyBudgetKrw);
    const row = overview.members.find((item) => item.id === member.id)!;
    expect(row.monthlyLimit).toBe(12);

    const publicState = publicOps(repos);
    expect(publicState.notice.enabled).toBe(true);
    expect(publicState.notice.level).toBe("warn");
    expect(publicState.maintenance.enabled).toBe(true);
  });

  it("신규 가입 크레딧 설정이 가입 즉시 지급된다", () => {
    const { repos } = testContext();
    saveOpsSettings(repos, { signupBonusProjects: 3 });
    const member = signup(repos, { email: uniqueEmail("bonus"), name: "보너스", password: "password123" });
    expect(readCreditBonus(repos, member.ownerKey)).toBe(3);
  });

  it("유료 요금제를 0원으로 저장하거나 빈 공지를 켜는 것은 막는다", () => {
    const { repos } = testContext();
    expect(() => saveOpsSettings(repos, { plans: { pro: { priceKrw: 0 } } })).toThrow(/0원/);
    expect(() => saveOpsSettings(repos, { notice: { enabled: true, text: "  " } })).toThrow(/문구/);
  });

  it("관리자 비밀번호를 바꾸면 새 값으로만 로그인되고, 되돌리면 환경변수 값으로 복귀한다", () => {
    const { repos } = testContext();
    expect(verifyAdminCredentials(config.adminId, config.adminPw)).toBe(true);

    setAdminPassword(repos, config.adminPw, "new-admin-pass-1234");
    expect(verifyAdminCredentials(config.adminId, config.adminPw, repos)).toBe(false);
    expect(verifyAdminCredentials(config.adminId, "new-admin-pass-1234", repos)).toBe(true);
    expect(() => setAdminPassword(repos, "wrong", "another-pass-1234")).toThrow(/현재 비밀번호/);

    resetAdminPassword(repos);
    expect(verifyAdminCredentials(config.adminId, config.adminPw, repos)).toBe(true);
  });
});
