import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";
import { createProjectViaApi, getBundle, syncCookies } from "./helpers";

const ADMIN_ID = process.env.ADMIN_ID ?? "admin";
// 관리자 비밀번호는 저장소에 두지 않는다. 테스트 실행 시 ADMIN_PW 로 주입한다.
const ADMIN_PW = process.env.ADMIN_PW ?? `test-${Math.random().toString(36).slice(2)}-pw`;

async function adminLogin(request: APIRequestContext) {
  const response = await request.post("/api/admin/login", { data: { id: ADMIN_ID, password: ADMIN_PW } });
  expect(response.status(), await response.text()).toBe(200);
}

async function signupMember(request: APIRequestContext, label: string): Promise<{ id: string; email: string; ownerKey: string }> {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  const response = await request.post("/api/auth/signup", {
    data: { email, name: "검증 회원", password: "password123" },
  });
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { user: { id: string; ownerKey: string } };
  return { id: body.user.id, email, ownerKey: body.user.ownerKey };
}

async function overview(request: APIRequestContext) {
  const response = await request.get("/api/admin/overview");
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

test.describe("관리자 페이지 · 회원 관리 · PG/결제", () => {
  test("관리자 로그인 없이는 /admin 과 /api/admin 이 막힌다", async ({ page, request }) => {
    await page.goto("/admin");
    await expect(page.getByTestId("admin-login")).toBeVisible({ timeout: 30_000 });

    const blocked = await request.get("/api/admin/overview");
    expect(blocked.status()).toBe(401);

    await page.getByTestId("admin-login-id").fill("admin");
    await page.getByTestId("admin-login-password").fill("wrong-password");
    await page.getByTestId("admin-login-submit").click();
    await expect(page.getByTestId("admin-login-error")).toBeVisible({ timeout: 20_000 });

    await page.getByTestId("admin-login-id").fill(ADMIN_ID);
    await page.getByTestId("admin-login-password").fill(ADMIN_PW);
    await page.getByTestId("admin-login-submit").click();
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("admin-dashboard-panel")).toBeVisible();
    for (const tab of ["dashboard", "revenue", "api", "members", "ops", "pg"]) {
      await expect(page.getByTestId(`admin-tab-${tab}`)).toBeVisible();
    }
  });

  test("회원 크레딧·요금제·정지가 반영되고, 결제는 PG 미연동을 정직하게 알린다", async ({ page, request }) => {
    const member = await signupMember(request, "member");
    await createProjectViaApi(request, { title: "회원 프로젝트" });

    await adminLogin(request);
    await syncCookies(page, request);
    await page.goto("/admin");
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("admin-tab-members").click();

    const row = page.getByTestId(`member-row-${member.id}`);
    await expect(row).toContainText(member.email, { timeout: 20_000 });

    await page.getByTestId(`member-credit-plus10-${member.id}`).click();
    await expect
      .poll(async () => {
        const data = await overview(request);
        return data.members.find((item: { id: string }) => item.id === member.id)?.creditBonus;
      }, { timeout: 30_000 })
      .toBe(10);
    // 무료 몫은 기기 체험 소진 여부에 따라 0~1건이므로, 충전이 반영됐는지는 보너스 값으로 확인한다.
    await expect(row).toContainText("보너스 10");

    await page.getByTestId(`member-plan-${member.id}`).selectOption("starter");
    await expect
      .poll(async () => {
        const data = await overview(request);
        return data.members.find((item: { id: string }) => item.id === member.id)?.planId;
      }, { timeout: 30_000 })
      .toBe("starter");

    await page.getByTestId(`member-suspend-${member.id}`).click();
    await expect
      .poll(async () => {
        const data = await overview(request);
        return data.members.find((item: { id: string }) => item.id === member.id)?.status;
      }, { timeout: 30_000 })
      .toBe("suspended");

    // 정지된 계정은 로그인할 수 없다.
    const relogin = await request.post("/api/auth/login", { data: { email: member.email, password: "password123" } });
    expect(relogin.status()).toBe(403);
    await page.getByTestId(`member-suspend-${member.id}`).click(); // 다시 활성화

    // 결제 화면: PG 미연동이면 결제창을 열지 않고, 주문은 대기로만 남는다.
    const buyer = await signupMember(request, "buyer");
    await syncCookies(page, request);
    await page.goto("/checkout?kind=plan&id=starter");
    await expect(page.getByTestId("checkout-summary")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("checkout-total")).toContainText("19,900원");
    await page.getByTestId("checkout-agree").check();
    await page.getByTestId("checkout-pay").click();
    await expect(page.getByTestId("checkout-notice")).toContainText("PG 연동 준비 중", { timeout: 30_000 });
    const orderId = (await page.getByTestId("checkout-order-id").innerText()).replace("주문번호:", "").trim();
    expect(orderId).toContain("NDP-");

    await adminLogin(request);
    await syncCookies(page, request);
    await page.goto("/admin");
    await page.getByTestId("admin-tab-revenue").click();
    const paymentRow = page.getByTestId(`payment-row-${orderId}`);
    await expect(paymentRow).toContainText("대기", { timeout: 20_000 });
    await expect(paymentRow).toContainText(buyer.email);

    // 미연동 상태에서는 결제해도 크레딧·요금제가 바뀌지 않는다.
    const data = await overview(request);
    const buyerRow = data.members.find((item: { id: string }) => item.id === buyer.id);
    expect(buyerRow.planId).toBe("free");
    expect(buyerRow.creditBonus).toBe(0);
  });

  test("PG 키를 저장하면 마스킹된 상태로 '키 저장됨'이 되고 secret 은 화면에 남지 않는다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    await page.goto("/admin");
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("admin-tab-pg").click();

    await page.getByTestId("pg-provider").selectOption("toss");
    await page.getByTestId("pg-mode").selectOption("test");
    await page.getByTestId("pg-client-key").fill("test_ck_verification_123456");
    await page.getByTestId("pg-secret-key").fill("test_sk_verification_secret_9876");
    await page.getByTestId("pg-webhook-secret").fill("whsec_verification");
    await page.getByTestId("pg-save").click();

    await expect(page.getByTestId("pg-status")).toContainText("키 저장됨", { timeout: 30_000 });
    await expect(page.getByTestId("pg-status")).toContainText("****");
    const html = await page.content();
    expect(html).not.toContain("test_sk_verification_secret_9876");

    const status = await request.get("/api/admin/pg");
    const body = (await status.json()) as { pg: { clientKeyMasked: string; hasSecretKey: boolean } };
    expect(body.pg.hasSecretKey).toBe(true);
    expect(body.pg.clientKeyMasked).toContain("*");

    // 정리: 검증용 키를 지워 미연동 상태로 되돌린다.
    const cleared = await request.put("/api/admin/pg", {
      data: { clientKey: "-", secretKey: "-", webhookSecret: "-" },
    });
    expect(cleared.status()).toBe(200);
    expect(((await cleared.json()) as { pg: { configured: boolean } }).pg.configured).toBe(false);
  });

  test("PG 기본값은 나이스페이먼츠이고, 키를 저장하면 샌드박스 모드로 마스킹된다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    const prepared = await request.put("/api/admin/pg", {
      data: { provider: "nicepay", mode: "test", clientKey: "-", secretKey: "-", webhookSecret: "-" },
    });
    expect(prepared.status(), await prepared.text()).toBe(200);

    await page.goto("/admin");
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("admin-tab-pg").click();
    await expect(page.getByTestId("pg-provider")).toHaveValue("nicepay");
    await expect(page.getByTestId("pg-status")).toContainText("미연동");
    await expect(page.getByTestId("pg-nicepay-guide")).toContainText("AUTHNICE.requestPay");
    await expect(page.getByTestId("pg-nicepay-guide")).toContainText("/api/payments/nicepay/return");

    await page.getByTestId("pg-client-key").fill("S2_af4543a0be4d49a98122e01ec2059a56");
    await page.getByTestId("pg-secret-key").fill("9eb85607103646da9f9c02b128f2e5eef");
    await page.getByTestId("pg-save").click();

    await expect(page.getByTestId("pg-status")).toContainText("나이스페이먼츠", { timeout: 30_000 });
    await expect(page.getByTestId("pg-status")).toContainText("샌드박스(테스트) 모드");
    await expect(page.getByTestId("pg-status")).toContainText("키 저장됨");
    const html = await page.content();
    expect(html).not.toContain("9eb85607103646da9f9c02b128f2e5eef");

    const config = await request.get("/api/payments/config");
    const body = (await config.json()) as { provider: string; ready: boolean; clientKey: string; scriptUrl?: string };
    expect(body.provider).toBe("nicepay");
    expect(body.ready).toBe(true);
    expect(body.scriptUrl).toContain("pay.nicepay.co.kr/v1/js");

    // 주문 생성 응답도 ready·clientKey 를 함께 내려 줘야 한다.
    // (예전 버그: ready 필드가 없어 키를 저장해도 /checkout 이 "PG 연동 준비 중" 폴백으로 빠졌다.)
    const order = await request.post("/api/payments/orders", { data: { itemKind: "plan", itemId: "starter" } });
    expect(order.status(), await order.text()).toBe(201);
    const orderBody = (await order.json()) as { pg: { ready: boolean; clientKey: string; statusText: string } };
    expect(orderBody.pg.ready).toBe(true);
    expect(orderBody.pg.clientKey).toBe("S2_af4543a0be4d49a98122e01ec2059a56");
    expect(orderBody.pg.statusText).toContain("키 저장됨");

    // 정리: 검증용 키를 지워 미연동 상태로 되돌린다.
    const cleared = await request.put("/api/admin/pg", {
      data: { clientKey: "-", secretKey: "-", webhookSecret: "-" },
    });
    expect(cleared.status()).toBe(200);
  });

  test("회원 프로젝트가 관리자 최근 목록에 보인다", async ({ page, request }) => {
    // 무료 체험은 기기당 1건이므로, 새 회원과 프로젝트는 별도 브라우저(컨텍스트)에서 만든다.
    const isolated = await playwrightRequest.newContext({
      baseURL: `http://127.0.0.1:${Number(process.env.NDP_E2E_PORT || 3100)}`,
    });
    const member = await signupMember(isolated, "recent");
    const created = await createProjectViaApi(isolated, { title: "관리자 목록 확인 상품" });
    await getBundle(isolated, created.id);
    await isolated.dispose();
    await adminLogin(request);
    await syncCookies(page, request);
    await page.goto("/admin");
    await expect(page.getByTestId("admin-recent-projects")).toContainText("관리자 목록 확인 상품", { timeout: 30_000 });
    await expect(page.getByTestId("admin-recent-projects")).toContainText(member.email);

    const adminCookie = await request.storageState();
    expect(adminCookie.cookies.some((cookie) => cookie.name === "ndp_admin")).toBe(true);
  });
});
