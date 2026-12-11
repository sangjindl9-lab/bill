import { describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { adminOverview, login, memberRows, signup, updateMember, verifyAdminCredentials, readCreditBonus } from "@/lib/services/authService";
import {
  applyPaidOrder,
  completeNicepayPayment,
  confirmOrder,
  createOrder,
  handleWebhook,
  isPgConfigured,
  nicepayAuthSignature,
  pgStatus,
  readPgConfig,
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

describe("나이스페이먼츠 직접 연동", () => {
  const CLIENT_KEY = "S2_af4543a0be4d49a98122e01ec2059a56";
  const SECRET_KEY = "9eb85607103646da9f9c02b128f2e5eef";
  const TID = "UT0000113m01012111051714341073";

  function configure(repos: ReturnType<typeof testContext>["repos"], mode: "test" | "live" = "test") {
    return savePgConfig(repos, { provider: "nicepay", mode, clientKey: CLIENT_KEY, secretKey: SECRET_KEY });
  }

  /** 테스트 파일 안에서는 DB 를 함께 쓰므로 앞 테스트가 저장한 키를 지우고 시작한다. */
  function resetPg(repos: ReturnType<typeof testContext>["repos"]) {
    return savePgConfig(repos, { provider: "nicepay", mode: "test", clientKey: "-", secretKey: "-", webhookSecret: "-" });
  }

  function authResponse(order: { orderId: string; amountKrw: number }, overrides: Record<string, string> = {}) {
    const authToken = "NICEUNTTB06096FF8F653AA366E7EEED1101AAAE";
    const amount = String(order.amountKrw);
    return {
      authResultCode: "0000",
      authResultMsg: "인증 성공",
      tid: TID,
      clientId: CLIENT_KEY,
      orderId: order.orderId,
      amount,
      authToken,
      signature: nicepayAuthSignature({ authToken, clientId: CLIENT_KEY, amount, secretKey: SECRET_KEY }),
      ...overrides,
    };
  }

  it("기본 PG사가 나이스페이먼츠이고, 시그니처는 hex(sha256(authToken+clientId+amount+SecretKey)) 규칙을 따른다", () => {
    const { repos } = testContext();
    resetPg(repos);
    expect(readPgConfig(repos).provider).toBe("nicepay");

    const signature = nicepayAuthSignature({
      authToken: "NICEUNTTB06096FF8F653AA366E7EEED1101AAAE",
      clientId: CLIENT_KEY,
      amount: "1004",
      secretKey: SECRET_KEY,
    });
    expect(signature).toBe(
      createHash("sha256").update(`NICEUNTTB06096FF8F653AA366E7EEED1101AAAE${CLIENT_KEY}1004${SECRET_KEY}`).digest("hex"),
    );
    expect(signature).toHaveLength(64);
  });

  it("키를 저장하면 나이스페이먼츠·샌드박스 모드로 표시하고 secret 은 숨긴다", () => {
    const { repos } = testContext();
    resetPg(repos);
    expect(pgStatus(repos).statusText).toContain("미연동");
    const status = configure(repos);
    expect(status.provider).toBe("nicepay");
    expect(status.providerLabel).toBe("나이스페이먼츠");
    expect(status.modeLabel).toContain("샌드박스");
    expect(status.statusText).toContain("나이스페이먼츠");
    expect(status.configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain(SECRET_KEY);

    const live = configure(repos, "live");
    expect(live.modeLabel).toContain("운영");
  });

  it("인증 응답 검증을 통과하면 승인 API 호출 후 플랜을 반영한다 (샌드박스 스텁)", async () => {
    const { repos } = testContext();
    configure(repos);
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });
    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "pro" });

    let usedTid = "";
    const result = await completeNicepayPayment(repos, authResponse(order), async (_pg, payment, tid) => {
      usedTid = tid;
      expect(payment.amountKrw).toBe(order.amountKrw);
      return { ok: true, paymentKey: tid, receiptUrl: "https://npg.nicepay.co.kr/issue/x" };
    });

    expect(usedTid).toBe(TID);
    expect(result.ok).toBe(true);
    expect(result.code).toBe("paid");
    expect(result.payment?.status).toBe("paid");
    expect(repos.settings.get(`plan:${user.ownerKey}`)).toBe("pro");
    const stored = repos.payments.getByOrderId(order.orderId)!;
    expect(stored.paymentKey).toBe(TID);
    expect(stored.receiptUrl).toBe("https://npg.nicepay.co.kr/issue/x");
  });

  it("금액이 다르거나 signature 가 틀리면 승인하지 않고 실패로 남긴다", async () => {
    const { repos } = testContext();
    configure(repos);
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });

    const cheap = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "starter" });
    const amountResult = await completeNicepayPayment(repos, authResponse(cheap, { amount: "1004" }), async () => {
      throw new Error("승인 API 를 호출하면 안 된다");
    });
    expect(amountResult.ok).toBe(false);
    expect(amountResult.code).toBe("amount_mismatch");
    expect(repos.payments.getByOrderId(cheap.orderId)?.status).toBe("failed");
    expect(repos.settings.get(`plan:${user.ownerKey}`)).toBe("free");

    const forged = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "pro" });
    const signatureResult = await completeNicepayPayment(repos, authResponse(forged, { signature: "deadbeef" }), async () => {
      throw new Error("승인 API 를 호출하면 안 된다");
    });
    expect(signatureResult.code).toBe("signature_mismatch");
    expect(repos.payments.getByOrderId(forged.orderId)?.status).toBe("failed");
    expect(repos.payments.getByOrderId(forged.orderId)?.failureReason).toContain("위변조");
  });

  it("키가 없으면 승인으로 꾸미지 않고 대기 상태로 남긴다", async () => {
    const { repos } = testContext();
    resetPg(repos);
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });
    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-10" });
    const result = await completeNicepayPayment(repos, authResponse(order), async () => ({ ok: true, paymentKey: TID }));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("pg_not_configured");
    expect(repos.payments.getByOrderId(order.orderId)?.status).toBe("pending");
    expect(readCreditBonus(repos, user.ownerKey)).toBe(0);
  });

  it("승인 실패는 실패로 남고, 같은 주문을 다시 보내도 크레딧이 두 번 늘지 않는다", async () => {
    const { repos } = testContext();
    configure(repos);
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });

    const failed = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-10" });
    const failedResult = await completeNicepayPayment(repos, authResponse(failed), async () => ({
      ok: false,
      reason: "카드 한도 초과",
    }));
    expect(failedResult.code).toBe("approve_failed");
    expect(failedResult.message).toContain("한도");
    expect(repos.payments.getByOrderId(failed.orderId)?.status).toBe("failed");

    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "credit", itemId: "credit-10" });
    const first = await completeNicepayPayment(repos, authResponse(order), async () => ({ ok: true, paymentKey: TID }));
    expect(first.code).toBe("paid");
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);

    let approvedAgain = false;
    const replay = await completeNicepayPayment(repos, authResponse(order), async () => {
      approvedAgain = true;
      return { ok: true, paymentKey: TID };
    });
    expect(replay.code).toBe("already_paid");
    expect(approvedAgain).toBe(false);
    expect(readCreditBonus(repos, user.ownerKey)).toBe(10);
  });

  it("인증 실패 응답은 주문을 실패로 기록한다", async () => {
    const { repos } = testContext();
    configure(repos);
    const user = signup(repos, { email: uniqueEmail(), name: "셀러", password: "password123" });
    const order = createOrder(repos, { ownerKey: user.ownerKey, userId: user.id, itemKind: "plan", itemId: "starter" });
    const result = await completeNicepayPayment(
      repos,
      authResponse(order, { authResultCode: "9999", authResultMsg: "사용자 취소" }),
      async () => ({ ok: true, paymentKey: TID }),
    );
    expect(result.code).toBe("auth_failed");
    expect(repos.payments.getByOrderId(order.orderId)?.failureReason).toContain("사용자 취소");
  });
});
