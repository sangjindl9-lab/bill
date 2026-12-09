import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { adminOverview, login, memberRows, signup, updateMember, verifyAdminCredentials, readCreditBonus } from "@/lib/services/authService";
import {
  applyPaidOrder,
  confirmOrder,
  createOrder,
  handleWebhook,
  isPgConfigured,
  pgStatus,
  savePgConfig,
} from "@/lib/services/paymentService";
import { hmacHex } from "@/lib/services/authService";
import { testContext } from "./helpers";

function uniqueEmail(): string {
  return `seller-${randomUUID().slice(0, 8)}@example.com`;
}

describe("회원 가입·로그인", () => {
  it("가입하면 ownerKey·무료 요금제가 만들어지고 로그인된다", () => {
    const { repos } = testContext();
    const email = uniqueEmail();
    const user = signup(repos, { email, name: "이상진", password: "password123" });
    expect(user.email).toBe(email);
    expect(user.ownerKey.length).toBeGreaterThanOrEqual(20);
    expect(repos.settings.get(`plan:${user.ownerKey}`)).toBe("free");
    expect(login(repos, { email, password: "password123" }).id).toBe(user.id);
  });

  it("중복 이메일·짧은 비밀번호·틀린 비밀번호를 막는다", () => {
    const { repos } = testContext();
    const email = uniqueEmail();
    signup(repos, { email, name: "A", password: "password123" });
    expect(() => signup(repos, { email, name: "B", password: "password123" })).toThrow(/이미 가입/);
    expect(() => signup(repos, { email: uniqueEmail(), name: "C", password: "short" })).toThrow(/8자/);
    expect(() => login(repos, { email, password: "nope-nope" })).toThrow(/맞지 않습니다/);
  });

  it("관리자 자격은 환경변수 값과만 일치한다", () => {
    expect(verifyAdminCredentials(config.adminId, config.adminPw)).toBe(true);
    expect(verifyAdminCredentials(config.adminId, "wrong")).toBe(false);
    expect(verifyAdminCredentials("other", config.adminPw)).toBe(false);
  });
});

describe("관리자 회원 관리", () => {
  it("크레딧 충전·요금제 변경이 회원 행에 반영된다", () => {
    const { repos } = testContext();
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });

    const before = memberRows(repos).find((member) => member.id === user.id)!;
    expect(before.remaining).toBe(1);

    updateMember(repos, user.id, { creditDelta: 10 });
    updateMember(repos, user.id, { planId: "starter" });
    const after = memberRows(repos).find((member) => member.id === user.id)!;
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);
    expect(after.planId).toBe("starter");
    expect(after.remaining).toBe(20);
  });

  it("정지하면 소유자 키가 바뀌어 기존 쿠키 접근이 끊기고 로그인이 막힌다", () => {
    const { repos } = testContext();
    const email = uniqueEmail();
    const user = signup(repos, { email, name: "셀러", password: "password123" });
    const oldOwner = user.ownerKey;

    updateMember(repos, user.id, { status: "suspended" });
    const suspended = repos.users.get(user.id)!;
    expect(suspended.status).toBe("suspended");
    expect(suspended.ownerKey).not.toBe(oldOwner);
    expect(() => login(repos, { email, password: "password123" })).toThrow(/정지/);

    updateMember(repos, user.id, { status: "active" });
    expect(login(repos, { email, password: "password123" }).status).toBe("active");
  });

  it("대시보드 숫자에 회원·프로젝트·결제가 잡힌다", () => {
    const { repos } = testContext();
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });
    const overview = adminOverview(repos);
    expect(overview.stats.users).toBeGreaterThanOrEqual(1);
    expect(overview.members.some((member) => member.id === user.id)).toBe(true);
    // 같은 워커에서 다른 테스트가 만든 결제가 있을 수 있으므로, 실제 결제 합계와 같은지 본다.
    const paidSum = repos.payments
      .listAll(1000)
      .filter((payment) => payment.status === "paid")
      .reduce((sum, payment) => sum + payment.amountKrw, 0);
    expect(overview.stats.revenueKrw).toBe(paidSum);
  });
});

describe("PG 설정·결제", () => {
  it("키가 없으면 미연동으로 정직하게 표시하고 결제 승인을 막는다", async () => {
    const { repos } = testContext();
    const user = signup(repos, { email: uniqueEmail(), name: "셀럽", password: "password123" });
    expect(isPgConfigured(repos)).toBe(false);
    expect(pgStatus(repos).statusText).toContain("미연동");

    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "starter" });
    expect(order.status).toBe("pending");
    expect(order.amountKrw).toBe(19_900);
    await expect(confirmOrder(repos, order.orderId, { paymentKey: "x" })).rejects.toThrow(/PG 연동 준비 중/);
    expect(repos.payments.getByOrderId(order.orderId)?.status).toBe("pending");
  });

  it("키를 저장하면 마스킹해서 돌려주고, secret 은 노출하지 않는다", () => {
    const { repos } = testContext();
    const status = savePgConfig(repos, {
      provider: "toss",
      mode: "test",
      clientKey: "test_ck_abcdefghijklmnop",
      secretKey: "test_sk_0123456789abcdef",
      webhookSecret: "whsec_1234",
    });
    expect(status.configured).toBe(true);
    expect(status.clientKeyMasked).toContain("*");
    expect(status.clientKeyMasked).not.toContain("abcdefghijklmnop");
    expect(status.hasSecretKey).toBe(true);
    expect(JSON.stringify(status)).not.toContain("test_sk_0123456789abcdef");
  });

  it("검증이 통과하면 플랜·크레딧이 반영되고, 실패하면 대기로 남는다", async () => {
    const { repos } = testContext();
    const user = signup(repos, { email: uniqueEmail(), name: "셀럽", password: "password123" });
    savePgConfig(repos, { provider: "toss", mode: "test", clientKey: "test_ck_1234567890", secretKey: "test_sk_1234567890" });

    const planOrder = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "pro" });
    const paid = await confirmOrder(repos, planOrder.orderId, { paymentKey: "pk_1" }, async () => ({ ok: true, paymentKey: "pk_1" }));
    expect(paid.status).toBe("paid");
    expect(repos.settings.get(`plan:${user.ownerKey}`)).toBe("pro");

    const creditOrder = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-10" });
    await confirmOrder(repos, creditOrder.orderId, { paymentKey: "pk_2" }, async () => ({ ok: true, paymentKey: "pk_2" }));
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);

    const failedOrder = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-1" });
    await expect(
      confirmOrder(repos, failedOrder.orderId, { paymentKey: "pk_3" }, async () => ({ ok: false, reason: "카드 한도 초과" })),
    ).rejects.toThrow(/한도/);
    expect(repos.payments.getByOrderId(failedOrder.orderId)?.status).toBe("failed");
  });

  it("웹훅은 서명이 맞을 때만 결제를 반영한다", () => {
    const { repos } = testContext();
    const user = signup(repos, { email: uniqueEmail(), name: "셀럽", password: "password123" });
    savePgConfig(repos, { provider: "toss", mode: "test", clientKey: "test_ck_1234567890", secretKey: "test_sk_1234567890", webhookSecret: "whsec_test" });
    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-10" });

    const body = JSON.stringify({ orderId: order.orderId, status: "paid", paymentKey: "pk_9" });
    expect(handleWebhook(repos, body, "deadbeef").status).toBe(401);
    expect(handleWebhook(repos, body, hmacHex("whsec_test", body)).ok).toBe(true);
    expect(repos.payments.getByOrderId(order.orderId)?.status).toBe("paid");
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);

    // 같은 주문을 다시 반영해도 크레딧이 두 번 늘지 않는다.
    applyPaidOrder(repos, repos.payments.getByOrderId(order.orderId)!);
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);
  });
});
