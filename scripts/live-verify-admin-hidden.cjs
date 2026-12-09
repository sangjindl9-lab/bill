const { chromium } = require("@playwright/test");

const BASE = "https://nuguna-detail-page-production.up.railway.app";
const OUT = "/workspace/browser";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });

  // ── 390px 모바일: 랜딩 + 햄버거 메뉴 ──
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const m = await mobile.newPage();
  await m.goto(BASE + "/", { waitUntil: "networkidle" });
  await m.screenshot({ path: `${OUT}/live-admin-hidden-390-landing.png`, fullPage: false });
  await m.getByTestId("menu-toggle").click();
  await m.getByTestId("mobile-menu").waitFor({ state: "visible" });
  await m.screenshot({ path: `${OUT}/live-admin-hidden-390-menu.png`, fullPage: false });
  const mobileMenuText = await m.getByTestId("mobile-menu").innerText();
  const mobileAdminLinks = await m.locator('a[href="/admin"]').count();
  console.log("390 mobile menu has '관리자':", mobileMenuText.includes("관리자"), "| /admin links:", mobileAdminLinks);

  // 회원 로그인 상태에서 /admin
  const member = await m.request.post(BASE + "/api/auth/login", {
    data: { email: "qa-verify-1209@example.com", password: "QaVerify1209!" },
  });
  console.log("member login:", member.status());
  const state = await m.request.storageState();
  await mobile.addCookies(state.cookies);
  await m.goto(BASE + "/admin", { waitUntil: "networkidle" });
  await m.getByTestId("admin-login").waitFor({ state: "visible" });
  await m.screenshot({ path: `${OUT}/live-admin-login-390-member.png`, fullPage: false });
  console.log("member -> admin dashboard count:", await m.getByTestId("admin-dashboard").count());
  console.log("member -> app-header count:", await m.locator(".app-header").count());

  // 틀린 비번 → 401
  await m.getByTestId("admin-login-id").fill("admin");
  await m.getByTestId("admin-login-password").fill("wrong-password");
  await m.getByTestId("admin-login-submit").click();
  await m.getByTestId("admin-login-error").waitFor({ state: "visible" });
  console.log("wrong password error:", (await m.getByTestId("admin-login-error").innerText()).trim());

  // 맞는 비번 → 관리자 센터(관리자 전용 헤더)
  await m.getByTestId("admin-login-password").fill("ddr3rdmix6014!");
  await m.getByTestId("admin-login-submit").click();
  await m.getByTestId("admin-dashboard").waitFor({ state: "visible" });
  await m.screenshot({ path: `${OUT}/live-admin-dashboard-390.png`, fullPage: false });
  console.log("admin header visible:", await m.getByTestId("admin-header").isVisible());
  console.log("app-header on admin:", await m.locator(".app-header").count(), "| footer:", await m.locator(".app-footer").count());

  // ── 1440 데스크톱: 랜딩 + 요금제 ──
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const d = await desktop.newPage();
  await d.goto(BASE + "/", { waitUntil: "networkidle" });
  await d.screenshot({ path: `${OUT}/live-admin-hidden-1440-landing.png`, fullPage: false });
  const bodyText = await d.locator("body").innerText();
  console.log("1440 /admin links:", await d.locator('a[href="/admin"]').count());
  console.log("1440 '크레딧 이월' present:", bodyText.includes("크레딧 이월"), "| '100% 이월':", bodyText.includes("100% 이월"));

  await d.goto(BASE + "/plans", { waitUntil: "networkidle" });
  await d.waitForTimeout(1500);
  await d.screenshot({ path: `${OUT}/live-plans-1440.png`, fullPage: false });
  const plansText = await d.locator("body").innerText();
  console.log("plans non-rollover rule:", plansText.includes("다음 달로 이월되지 않고 매월 리셋"));
  console.log("plans '크레딧 이월' present:", plansText.includes("크레딧 이월"));

  await m.getByTestId("admin-logout").click();
  await browser.close();
})();
