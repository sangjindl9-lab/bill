import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const ADMIN_ID = process.env.ADMIN_ID ?? "admin";
const ADMIN_PW = process.env.ADMIN_PW ?? "ndp-e2e-admin-pw";

/** API 로 만든 쿠키를 브라우저 컨텍스트로 옮긴다. */
async function syncCookies(page: Page, request: APIRequestContext): Promise<void> {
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

async function signupMember(request: APIRequestContext): Promise<string> {
  const email = `verify17-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.com`;
  const response = await request.post("/api/auth/signup", {
    data: { email, name: "일반 회원", password: "password123" },
  });
  expect(response.status(), await response.text()).toBe(201);
  return email;
}

test.describe("검증 17 — 관리자 링크 비노출·관리자 접근 통제", () => {
  test("비로그인 방문자에게 관리자 링크가 전혀 보이지 않는다 (1440px·390px·푸터)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-title")).toBeVisible();

    // 데스크톱: 헤더·본문·푸터 어디에도 /admin 링크가 없다.
    await expect(page.locator('a[href="/admin"]')).toHaveCount(0);
    await expect(page.locator("footer").getByText("관리자", { exact: true })).toHaveCount(0);

    // 390px 모바일 햄버거 메뉴에도 없다.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("menu-toggle").click();
    const menu = page.getByTestId("mobile-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByText("사용 설명서").first()).toBeVisible();
    await expect(menu.locator('a[href="/admin"]')).toHaveCount(0);
    await expect(menu.getByText("관리자", { exact: true })).toHaveCount(0);
  });

  test("일반 회원 세션으로는 /admin 대시보드가 열리지 않고 관리자 API 는 401 이다", async ({ page, request }) => {
    await signupMember(request);
    await syncCookies(page, request);

    const loginCheck = await request.get("/api/admin/login");
    expect((await loginCheck.json()) as { admin: boolean }).toEqual({ admin: false });
    expect((await request.get("/api/admin/overview")).status()).toBe(401);

    await page.goto("/admin");
    await expect(page.getByTestId("admin-login")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("admin-dashboard")).toHaveCount(0);

    // 회원 세션이어도 일반 메뉴에 관리자 링크가 생기지 않는다.
    await page.goto("/");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("mobile-menu")).toBeVisible();
    await expect(page.locator('a[href="/admin"]')).toHaveCount(0);
  });

  test("/admin 화면에는 일반 사용자 헤더·푸터가 없고 관리자 전용 헤더만 보인다", async ({ page }) => {
    // 로그인 화면: 일반 헤더(크레딧·알림·햄버거)·푸터 없이 중앙 카드만
    await page.goto("/admin");
    await expect(page.getByTestId("admin-login")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".app-header")).toHaveCount(0);
    await expect(page.locator(".app-footer")).toHaveCount(0);
    await expect(page.getByTestId("menu-toggle")).toHaveCount(0);
    await expect(page.locator(".credit-badge")).toHaveCount(0);
    await expect(page.getByTestId("admin-back-site")).toBeVisible();

    // 로그인 후: 관리자 전용 헤더(브랜드 · Admin, 사이트로 이동, 로그아웃)만
    await page.getByTestId("admin-login-id").fill(ADMIN_ID);
    await page.getByTestId("admin-login-password").fill(ADMIN_PW);
    await page.getByTestId("admin-login-submit").click();
    await expect(page.getByTestId("admin-header")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("admin-header")).toContainText("Admin");
    await expect(page.getByTestId("admin-goto-site")).toBeVisible();
    await expect(page.getByTestId("admin-logout")).toBeVisible();
    await expect(page.locator(".app-header")).toHaveCount(0);
    await expect(page.locator(".app-footer")).toHaveCount(0);
    await expect(page.locator(".credit-badge")).toHaveCount(0);
  });

  test("틀린 아이디·비밀번호는 401 로 거부되고, 맞는 자격만 대시보드로 들어간다", async ({ page, request }) => {
    // 틀린 자격 — API 와 화면 모두 거부
    const wrongId = await request.post("/api/admin/login", { data: { id: "not-admin", password: ADMIN_PW } });
    expect(wrongId.status()).toBe(401);
    const wrongPw = await request.post("/api/admin/login", { data: { id: ADMIN_ID, password: "wrong-password" } });
    expect(wrongPw.status()).toBe(401);

    await page.goto("/admin");
    await expect(page.getByTestId("admin-login")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("admin-login-id").fill(ADMIN_ID);
    await page.getByTestId("admin-login-password").fill("wrong-password");
    await page.getByTestId("admin-login-submit").click();
    await expect(page.getByTestId("admin-login-error")).toContainText("맞지 않습니다");
    await expect(page.getByTestId("admin-dashboard")).toHaveCount(0);

    // 맞는 자격 — 관리자 센터와 6개 탭
    await page.getByTestId("admin-login-password").fill(ADMIN_PW);
    await page.getByTestId("admin-login-submit").click();
    await expect(page.getByTestId("admin-dashboard")).toBeVisible({ timeout: 30_000 });
    for (const tab of ["dashboard", "revenue", "api", "members", "ops", "pg"]) {
      await expect(page.getByTestId(`admin-tab-${tab}`)).toBeVisible();
    }
  });

  test("크레딧 이월 문구가 랜딩·요금제에서 사라지고 당월 소진으로 안내된다", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("landing-hero")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("크레딧 이월");
    await expect(page.locator("body")).not.toContainText("남은 크레딧은 100% 이월");
    await expect(page.locator("body")).not.toContainText("미사용 크레딧 100% 이월");

    await page.goto("/plans");
    await expect(page.getByTestId("plans-page")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("body")).toContainText("다음 달로 이월되지 않고 매월 리셋");
  });

  test("모바일 메뉴에서 로그인·회원가입과 이메일·로그아웃이 상태에 맞게 보이고 동작한다", async ({ page, request }) => {
    // 공통 로그인 세션을 먼저 비우고 비로그인 상태부터 확인한다.
    await request.post("/api/auth/logout");
    await page.context().clearCookies();
    await syncCookies(page, request);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("menu-toggle")).toBeVisible();

    // 비로그인: 로그인 / 회원가입
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("mobile-menu")).toBeVisible();
    await expect(page.getByTestId("mobile-login")).toBeVisible();
    await expect(page.getByTestId("mobile-signup")).toBeVisible();
    await expect(page.getByTestId("mobile-logout")).toHaveCount(0);

    // 회원가입 버튼은 가입 탭으로 이동한다.
    await page.getByTestId("mobile-signup").click();
    await expect(page.getByTestId("login-page")).toBeVisible();
    await expect(page.getByTestId("login-tab-signup")).toHaveAttribute("aria-selected", "true");

    // 로그인 상태: 이메일 표시 + 로그아웃
    const email = await signupMember(request);
    await syncCookies(page, request);
    await page.goto("/");
    await page.getByTestId("menu-toggle").click();
    const account = page.getByTestId("mobile-account");
    await expect(account).toContainText(email);
    await expect(page.getByTestId("mobile-logout")).toBeVisible();
    await expect(page.getByTestId("mobile-login")).toHaveCount(0);

    await page.getByTestId("mobile-logout").click();
    await expect(page.getByTestId("mobile-menu")).toHaveCount(0);
    await expect(page.getByTestId("header-account")).toHaveCount(0);
    // 다시 열면 비로그인 상태의 로그인·회원가입이 돌아온다.
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("mobile-login")).toBeVisible();
    const me = await page.request.get("/api/auth/me");
    expect(((await me.json()) as { user: unknown }).user).toBeNull();
  });

  test("데스크톱 헤더에서도 로그아웃이 보이고 동작한다", async ({ page, request }) => {
    await signupMember(request);
    await syncCookies(page, request);
    await page.goto("/");
    await expect(page.getByTestId("header-account")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("header-logout").click();
    await expect(page.getByTestId("header-login")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("header-account")).toHaveCount(0);
  });

  test("일반 회원으로 로그인하면 남아 있던 관리자 세션이 지워진다", async ({ request }) => {
    const adminLogin = await request.post("/api/admin/login", { data: { id: ADMIN_ID, password: ADMIN_PW } });
    expect(adminLogin.status(), await adminLogin.text()).toBe(200);
    expect(((await (await request.get("/api/admin/login")).json()) as { admin: boolean }).admin).toBe(true);

    await signupMember(request);

    const cookies = (await request.storageState()).cookies.map((cookie) => cookie.name);
    expect(cookies).not.toContain("ndp_admin");
    expect(((await (await request.get("/api/admin/login")).json()) as { admin: boolean }).admin).toBe(false);
    expect((await request.get("/api/admin/overview")).status()).toBe(401);
  });
});
