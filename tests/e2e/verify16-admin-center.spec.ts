import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const ADMIN_ID = process.env.ADMIN_ID ?? "admin";
// 관리자 비밀번호는 저장소에 두지 않는다. 테스트 실행 시 ADMIN_PW 로 주입한다.
const ADMIN_PW = process.env.ADMIN_PW ?? `test-${Math.random().toString(36).slice(2)}-pw`;

async function adminLogin(request: APIRequestContext) {
  const response = await request.post("/api/admin/login", { data: { id: ADMIN_ID, password: ADMIN_PW } });
  expect(response.status(), await response.text()).toBe(200);
}

/** 관리자 쿠키를 브라우저 컨텍스트로 옮긴다. */
async function syncCookies(page: Page, request: APIRequestContext) {
  const state = await request.storageState();
  const cookies = state.cookies.map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: "127.0.0.1",
    path: cookie.path ?? "/",
    httpOnly: cookie.httpOnly,
    secure: false,
    sameSite: "Lax" as const,
  }));
  await page.context().addCookies(cookies);
}

async function openTab(page: Page, tab: string) {
  await page.goto("/admin");
  await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId(`admin-tab-${tab}`).click();
}

test.describe("관리자 센터 · 매출·API·운영 설정", () => {
  test("대시보드는 매출·AI KPI 와 차트, 공급자 비중을 보여 준다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    await openTab(page, "dashboard");

    const panel = page.getByTestId("admin-dashboard-panel");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText("오늘 매출");
    await expect(panel).toContainText("월 예산 소진율");
    await expect(panel).toContainText("이번 달 AI 비용");
    // 매출·호출 기록이 없으면 빈 상태 안내, 있으면 SVG 차트가 보인다.
    await expect(page.getByTestId("admin-chart-revenue").locator("svg, .chart-empty").first()).toBeVisible();
    await expect(page.getByTestId("admin-chart-ai").locator("svg, .chart-empty").first()).toBeVisible();
    await expect(page.getByTestId("admin-provider-share")).toBeVisible();
    await expect(page.getByTestId("admin-recent-projects")).toBeVisible();
  });

  test("매출·결제 탭은 기간·상태 필터와 CSV 내려받기를 제공하고, 대기 주문을 취소한다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    await openTab(page, "revenue");

    const revenue = page.getByTestId("admin-revenue");
    await expect(revenue).toBeVisible({ timeout: 30_000 });
    await expect(revenue).toContainText("총 매출");
    await expect(revenue).toContainText("순 매출");

    for (const period of ["today", "week", "month", "all"]) {
      await page.getByTestId(`revenue-period-${period}`).click();
      await expect(page.getByTestId(`revenue-period-${period}`)).toHaveClass(/is-active/);
    }

    // 주문을 하나 만들어 대기 상태로 두고, 관리자 화면에서 취소한다.
    // 결제 주문은 로그인 회원만 만들 수 있어 검증용 회원을 먼저 만든다.
    const signup = await request.post("/api/auth/signup", {
      data: { email: `e2e-order-${Date.now()}@example.com`, name: "주문 검증", password: "password123" },
    });
    expect(signup.status(), await signup.text()).toBe(201);
    const created = await request.post("/api/payments/orders", { data: { itemKind: "plan", itemId: "starter" } });
    expect(created.status(), await created.text()).toBe(201);
    const orderId = ((await created.json()) as { order: { orderId: string } }).order.orderId;

    await page.getByTestId("revenue-status-all").click();
    await page.reload();
    await page.getByTestId("admin-tab-revenue").click();
    const row = page.getByTestId(`payment-row-${orderId}`);
    await expect(row).toContainText("대기", { timeout: 20_000 });
    await row.getByTestId(`payment-cancel-${orderId}`).click();
    await expect(page.getByTestId("refund-confirm")).toBeVisible();
    await page.getByTestId("refund-reason").fill("검증용 주문 취소");
    await page.getByTestId("refund-confirm").click();
    await expect(page.getByTestId("revenue-notice")).toContainText("대기 주문을 취소", { timeout: 30_000 });
    await expect(row).toContainText("실패", { timeout: 20_000 });

    // 회원 가입으로 관리자 쿠키가 지워지므로(보안 분리) 내려받기 전에 다시 로그인한다.
    await adminLogin(request);
    const csv = await request.get("/api/admin/revenue/export?period=all");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain("주문번호");
  });

  test("API·비용 관리 탭에서 예산·한도를 저장하면 즉시 반영되고, 키 상태가 마스킹되어 보인다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    await openTab(page, "api");

    const panel = page.getByTestId("admin-api-usage");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText("이번 달 호출");
    await expect(page.getByTestId("admin-api-logs")).toBeVisible();
    await expect(page.getByTestId("ai-enabled-chip")).toBeVisible();

    await page.getByTestId("ai-budget").fill("50000");
    await page.getByTestId("ai-daily-limit").fill("5");
    await page.getByTestId("ai-monthly-limit").fill("60");
    await page.getByTestId("ai-save").click();
    await expect(page.getByTestId("api-usage-notice")).toContainText("저장", { timeout: 30_000 });

    const saved = await request.get("/api/admin/api-usage");
    expect(saved.status()).toBe(200);
    const body = (await saved.json()) as {
      settings: { monthlyBudgetKrw: number; perUserDailyLimit: number; perUserMonthlyLimit: number };
      keys: { openai: { masked: string; source: string } };
    };
    expect(body.settings.monthlyBudgetKrw).toBe(50_000);
    expect(body.settings.perUserDailyLimit).toBe(5);
    expect(body.settings.perUserMonthlyLimit).toBe(60);

    // 키가 없으면 연결 테스트는 '키 없음'을 정직하게 알린다(가짜 성공 금지).
    if (body.keys.openai.source === "none") {
      await page.getByTestId("ai-test-openai").click();
      await expect(page.getByTestId("api-usage-notice")).toContainText("키가 없습니다", { timeout: 30_000 });
    }

    // 원복: 예산·한도를 기본(0)으로 되돌린다.
    await request.put("/api/admin/api-usage", {
      data: { monthlyBudgetKrw: 0, perUserDailyLimit: 0, perUserMonthlyLimit: 0 },
    });
  });

  test("운영 설정에서 요금제 가격을 바꾸면 랜딩·요금제 화면에 반영되고, 공지·점검 모드가 화면에 나타난다", async ({ page, request }) => {
    await adminLogin(request);
    await syncCookies(page, request);
    await openTab(page, "ops");

    await expect(page.getByTestId("admin-ops")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("ops-plan-price-starter").fill("20900");
    await page.getByTestId("ops-plan-limit-starter").fill("11");
    await page.getByTestId("ops-plans-save").click();
    await expect(page.getByTestId("ops-notice")).toContainText("저장", { timeout: 30_000 });

    const plans = await request.get("/api/plans");
    const planBody = (await plans.json()) as { plans: { id: string; priceKrw: number; monthlyProjects: number }[] };
    const starter = planBody.plans.find((plan) => plan.id === "starter")!;
    expect(starter.priceKrw).toBe(20_900);
    expect(starter.monthlyProjects).toBe(11);

    await page.goto("/");
    await expect(page.getByTestId("landing-plan-starter")).toContainText("20,900원", { timeout: 30_000 });

    // 공지 배너
    await page.goto("/admin");
    await page.getByTestId("admin-tab-ops").click();
    await page.getByTestId("ops-notice-enabled").selectOption("on");
    await page.getByTestId("ops-notice-text").fill("검증 공지: 12월 할인 안내");
    await page.getByTestId("ops-notice-save").click();
    await expect(page.getByTestId("ops-notice")).toContainText("저장", { timeout: 30_000 });
    await page.goto("/plans");
    await expect(page.getByTestId("ops-banner")).toContainText("검증 공지: 12월 할인 안내", { timeout: 30_000 });

    // 점검 모드: 관리자 화면에는 덮이지 않고, 일반 화면만 덮인다.
    await page.goto("/admin");
    await page.getByTestId("admin-tab-ops").click();
    await page.getByTestId("ops-maintenance-enabled").selectOption("on");
    await page.getByTestId("ops-maintenance-message").fill("검증용 점검 안내입니다.");
    await page.getByTestId("ops-maintenance-save").click();
    await expect(page.getByTestId("ops-notice")).toContainText("저장", { timeout: 30_000 });
    await page.goto("/plans");
    await expect(page.getByTestId("ops-maintenance")).toContainText("검증용 점검 안내입니다.", { timeout: 30_000 });
    await page.goto("/admin");
    await expect(page.getByTestId("ops-maintenance")).toHaveCount(0);

    // 원복: 가격·공지·점검을 모두 기본값으로.
    await request.put("/api/admin/ops", {
      data: {
        plans: { starter: { priceKrw: 19_900, monthlyProjects: 10 } },
        notice: { enabled: false, text: "", link: "", level: "info" },
        maintenance: { enabled: false },
      },
    });
    const restored = await request.get("/api/plans");
    const restoredBody = (await restored.json()) as { plans: { id: string; priceKrw: number }[] };
    expect(restoredBody.plans.find((plan) => plan.id === "starter")?.priceKrw).toBe(19_900);
  });

  test("390px 모바일에서도 관리자 탭·KPI 가로 넘침이 없다", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await adminLogin(request);
    await syncCookies(page, request);
    await page.goto("/admin");
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });

    for (const tab of ["dashboard", "revenue", "api", "members", "ops"]) {
      await page.getByTestId(`admin-tab-${tab}`).click();
      await page.waitForTimeout(600);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${tab} 탭 가로 넘침`).toBeLessThanOrEqual(1);
    }
    await expect(page.getByTestId("admin-tab-ops")).toBeVisible();
  });
});
