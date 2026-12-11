import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { USER_COOKIE } from "@/lib/auth/cookies";
import { createToken } from "@/lib/auth/tokens";
import { signup } from "@/lib/services/authService";
import { pgClientConfig, pgStatus, savePgConfig } from "@/lib/services/paymentService";
import { POST } from "@/app/api/payments/orders/route";
import { testContext } from "./helpers";

/**
 * 회귀 방지: 예전에는 POST /api/payments/orders 가 pgStatus() 를 그대로 내려 줘서
 * ready 필드가 없었고, 키를 저장해 둬도 /checkout 이 "PG 연동 준비 중(테스트 모드)" 폴백으로
 * 빠졌다. 주문 응답 하나로 결제창을 열 수 있는지 판단할 수 있어야 한다.
 */

interface OrderResponse {
  order: { orderId: string; amountKrw: number; status: string };
  pg: { provider: string; mode: string; ready: boolean; clientKey: string; scriptUrl?: string; statusText: string };
}

function orderRequest(userId: string): NextRequest {
  const token = createToken(userId, 600, Date.now(), "user");
  return new NextRequest(new URL("http://127.0.0.1:3100/api/payments/orders"), {
    method: "POST",
    headers: { cookie: `${USER_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify({ itemKind: "plan", itemId: "starter" }),
  });
}

function member() {
  const { repos } = testContext();
  const user = signup(repos, {
    email: `ready-check-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`,
    name: "셀러",
    password: "password123",
  });
  return { repos, user };
}

describe("주문 생성 응답의 PG 준비 상태", () => {
  afterEach(() => {
    savePgConfig(testContext().repos, { clientKey: "-", secretKey: "-", webhookSecret: "-" });
  });

  it("나이스페이먼츠 키가 저장돼 있으면 ready·clientKey 를 내려 준다", async () => {
    const { repos, user } = member();
    savePgConfig(repos, {
      provider: "nicepay",
      mode: "test",
      clientKey: "S2_testclientkey123456",
      secretKey: "testsecretkey123456",
    });

    const response = await POST(orderRequest(user.id));
    expect(response.status).toBe(201);
    const body = (await response.json()) as OrderResponse;

    expect(body.pg.ready).toBe(true);
    expect(body.pg.provider).toBe("nicepay");
    expect(body.pg.mode).toBe("test");
    expect(body.pg.clientKey).toBe("S2_testclientkey123456");
    expect(body.pg.scriptUrl).toContain("pay.nicepay.co.kr/v1/js");
    expect(body.pg.statusText).toContain("키 저장됨");
  });

  it("키가 없으면 ready=false 이고 clientKey 를 내보내지 않는다", async () => {
    const { repos, user } = member();
    savePgConfig(repos, { clientKey: "-", secretKey: "-", webhookSecret: "-" });

    const response = await POST(orderRequest(user.id));
    const body = (await response.json()) as OrderResponse;

    expect(body.pg.ready).toBe(false);
    expect(body.pg.clientKey).toBe("");
    expect(body.pg.statusText).toContain("미연동");
  });

  it("Secret Key 만 빠져 있으면 ready=false 이고 어느 키가 없는지 알려 준다", async () => {
    const { repos, user } = member();
    savePgConfig(repos, { provider: "nicepay", mode: "test", clientKey: "S2_onlyclientkey1234", secretKey: "-" });

    const response = await POST(orderRequest(user.id));
    const body = (await response.json()) as OrderResponse;

    expect(body.pg.ready).toBe(false);
    expect(body.pg.clientKey).toBe("");
    expect(body.pg.statusText).toContain("Secret Key");
    expect(body.pg.statusText).toContain("없어");
  });

  it("로그인하지 않으면 주문을 만들지 않는다", async () => {
    const request = new NextRequest(new URL("http://127.0.0.1:3100/api/payments/orders"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ itemKind: "plan", itemId: "starter" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(401);
  });
});

describe("PG 키 종류와 모드가 어긋나면 결제창을 열지 않는다", () => {
  afterEach(() => {
    savePgConfig(testContext().repos, { clientKey: "-", secretKey: "-", webhookSecret: "-" });
  });

  it("운영(R2_) 키 + 샌드박스 모드는 막고 이유를 알려 준다", () => {
    const { repos } = testContext();
    savePgConfig(repos, {
      provider: "nicepay",
      mode: "test",
      clientKey: "R2_46f7b4131e84472b88ca9d4ea73fbac9",
      secretKey: "livesecretkey123456",
    });

    const status = pgStatus(repos);
    expect(status.configured).toBe(true);
    expect(status.checkoutReady).toBe(false);
    expect(status.blockedReason).toContain("운영(R2_)");
    expect(status.statusText).toContain("모드를 '운영 모드'로");

    const config = pgClientConfig(repos);
    expect(config.ready).toBe(false);
    expect(config.clientKey).toBe("");
  });

  it("샌드박스(S2_) 키 + 운영 모드도 막는다", () => {
    const { repos } = testContext();
    savePgConfig(repos, {
      provider: "nicepay",
      mode: "live",
      clientKey: "S2_af4543a0be4d49a98122e01ec2059a56",
      secretKey: "sandboxsecretkey1234",
    });

    expect(pgStatus(repos).checkoutReady).toBe(false);
    expect(pgClientConfig(repos).blockedReason).toContain("샌드박스(S2_)");
  });

  it("키 종류와 모드가 맞으면 연다", () => {
    const { repos } = testContext();
    savePgConfig(repos, {
      provider: "nicepay",
      mode: "live",
      clientKey: "R2_46f7b4131e84472b88ca9d4ea73fbac9",
      secretKey: "livesecretkey123456",
    });

    const config = pgClientConfig(repos);
    expect(config.ready).toBe(true);
    expect(config.clientKey).toContain("R2_");
    expect(config.blockedReason).toBeNull();
  });
});
