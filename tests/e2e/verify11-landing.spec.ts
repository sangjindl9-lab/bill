import { expect, test } from "@playwright/test";
import { createProjectViaApi, openEditor, runDraftViaApi, syncCookies } from "./helpers";

function collectErrors(page: import("@playwright/test").Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(String(err)));
  return errors;
}

test.describe("홈페이지(랜딩)·작업실·헤더 개편", () => {
  test("랜딩 페이지가 히어로·쇼케이스·강점·이용방법·요금제·FAQ를 보여 준다", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/");

    await expect(page.getByTestId("landing-hero")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("landing-hero")).toContainText("사진 1장이면");
    await expect(page.getByTestId("landing-cta-start")).toHaveAttribute("href", "/new");
    await expect(page.getByTestId("landing-cta-workspace")).toHaveAttribute("href", "/workspace");

    // 쇼케이스 3종 + 예시 미리보기 모달
    await expect(page.getByTestId("landing-showcase")).toBeVisible();
    for (const id of ["fashion", "beauty", "living"]) {
      await expect(page.getByTestId(`showcase-${id}`)).toBeVisible();
    }
    await page.getByTestId("showcase-beauty").click();
    await expect(page.getByTestId("showcase-modal")).toBeVisible();
    await expect(page.getByTestId("showcase-modal")).toContainText("세라마이드");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("showcase-modal")).toHaveCount(0);

    // 강점 6 · 이용 방법 4 · 요금제 4
    await expect(page.getByTestId("landing-strengths").locator("article")).toHaveCount(6);
    await expect(page.getByTestId("landing-steps").locator("article")).toHaveCount(4);
    await expect(page.getByTestId("landing-pricing").locator("article")).toHaveCount(4);
    await expect(page.getByTestId("landing-plan-starter")).toContainText("19,900원");
    await expect(page.getByTestId("landing-plan-pro")).toContainText("49,000원");
    await expect(page.getByTestId("landing-plan-agency")).toContainText("129,000원");
    await expect(page.getByTestId("landing-faq").locator("details")).toHaveCount(8);

    // 상세페이지 결과물에는 푸터가 없다는 원칙이 랜딩 FAQ에도 적혀 있다.
    await expect(page.getByTestId("landing-faq")).toContainText("워터마크");

    expect(errors).toEqual([]);
  });

  test("헤더 코인 배지·설명서 버튼과 작업실의 크레딧·설명서 카드가 보인다", async ({ page, request }) => {
    const errors = collectErrors(page);
    const created = await createProjectViaApi(request, { title: "작업실 확인 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-workspace-${created.id}`);
    await syncCookies(page, request);

    await page.goto("/workspace");
    await expect(page.getByTestId("workspace")).toBeVisible({ timeout: 30_000 });

    // 헤더: 남은 크레딧 배지 + 설명서 버튼 (모든 화면 공통)
    await expect(page.getByTestId("credit-badge")).toBeVisible();
    await expect(page.getByTestId("credit-remaining")).toContainText(/\d+건/);
    await expect(page.getByTestId("header-guide")).toHaveAttribute("href", "/guide");

    // 작업실: 코인/사용량 카드 + 3분 사용 설명서 카드
    await expect(page.getByTestId("workspace-credit-card")).toContainText("이번 달 크레딧");
    await expect(page.getByTestId("workspace-remaining")).toContainText(/\d+/);
    await expect(page.getByTestId("workspace-credit-card")).toContainText("수정은 0코인");
    await expect(page.getByTestId("workspace-guide")).toContainText("3분 사용 설명서");
    await expect(page.getByTestId("workspace-guide")).toContainText("사진 1장 올리기");
    await expect(page.getByTestId("workspace-guide-link")).toHaveAttribute("href", "/guide");

    // 프로젝트 카드: 썸네일 + 상태 + 편집 버튼
    const card = page.getByTestId(`project-card-${created.id}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText("작업실 확인 상품");
    await expect(card.locator("img")).toHaveAttribute("src", new RegExp(`/api/projects/${created.id}/files/photos/`));
    await expect(card.locator("a", { hasText: "편집" })).toHaveAttribute("href", `/projects/${created.id}`);

    // 예전 목록 주소는 작업실로 보낸다.
    await page.goto("/projects");
    await expect(page).toHaveURL(/\/workspace$/);

    expect(errors).toEqual([]);
  });

  test("모바일 390px에서 랜딩·작업실이 가로로 넘치지 않고 헤더 메뉴가 보인다", async ({ page, request }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/");
    await expect(page.getByTestId("landing-hero")).toBeVisible({ timeout: 30_000 });
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByTestId("credit-badge")).toBeVisible();
    // 모바일 헤더는 햄버거 메뉴로 접힌다.
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("mobile-menu")).toBeVisible();
    await expect(page.getByTestId("mobile-menu").getByRole("link", { name: "작업실" })).toBeVisible();
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("mobile-menu")).toHaveCount(0);

    const created = await createProjectViaApi(request, { title: "모바일 작업실 상품" });
    await syncCookies(page, request);
    await page.goto("/workspace");
    await expect(page.getByTestId("workspace-credit-card")).toBeVisible({ timeout: 30_000 });
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByTestId(`project-card-${created.id}`)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("에디터에도 코인 배지가 보이고 기존 편집 기능이 그대로 동작한다", async ({ page, request }) => {
    const errors = collectErrors(page);
    const created = await createProjectViaApi(request, { title: "에디터 헤더 확인 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-editor-header-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    await expect(page.getByTestId("credit-badge")).toBeVisible();
    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });

    // 텍스트 편집 → 자동 저장 (기존 기능 회귀)
    await expect(page.getByTestId("edit-text-shortcut")).toBeVisible();
    await page.getByTestId("block-item-hook").click();
    await expect(page.getByTestId("hook-title")).toBeVisible();
    await page.getByTestId("hook-title").fill("헤더 개편 후에도 저장되는 후킹 제목");
    await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 15_000 });
    await expect(frame.getByText("헤더 개편 후에도 저장되는 후킹 제목")).toBeVisible({ timeout: 30_000 });

    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/projects/${created.id}`);
    await expect(page.getByTestId("credit-badge")).toBeVisible({ timeout: 30_000 });
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    expect(errors).toEqual([]);
  });
});

test.describe("모바일 에디터 화면 전환", () => {
  test("390px에서 AI 명령 → 직접 편집 → 미리보기 → 내보내기가 실제로 화면을 바꾼다", async ({ page, request }) => {
    test.setTimeout(300_000);
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await createProjectViaApi(request, { title: "모바일 화면 전환 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-mobile-view-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const frame = page.frameLocator("[data-testid=preview-frame]");

    // 미리보기가 기본 화면
    await expect(page.getByTestId("mobile-tab-preview")).toHaveAttribute("aria-current", "true");
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });

    // ✨ AI 명령 — 누르면 입력창이 바로 보이고 미리보기는 사라진다.
    await page.getByTestId("mobile-tab-chat").click();
    await expect(page.getByTestId("chat-input")).toBeVisible();
    await expect(page.getByTestId("preview-frame")).toBeHidden();
    await expect(page.getByTestId("mobile-tab-chat")).toHaveAttribute("aria-current", "true");

    // ✏️ 직접 편집 — 블록 편집기가 바로 보인다.
    await page.getByTestId("mobile-tab-blocks").click();
    await expect(page.getByTestId("block-editor")).toBeVisible();
    await expect(page.getByTestId("chat-input")).toHaveCount(0);

    // 👁️ 미리보기 — 다시 미리보기만 보인다.
    await page.getByTestId("mobile-tab-preview").click();
    await expect(page.getByTestId("preview-frame")).toBeVisible();
    await expect(page.getByTestId("block-editor")).toBeHidden();

    // 📤 내보내기 — 내보내기 버튼이 바로 보인다.
    await page.getByTestId("mobile-tab-export").click();
    await expect(page.getByTestId("export-jpg")).toBeVisible();

    // 미리보기 문구 클릭 → 자동으로 직접 편집 화면으로 전환 + 해당 입력칸 포커스
    await page.getByTestId("mobile-tab-preview").click();
    await expect(page.getByTestId("preview-frame")).toBeVisible();
    await frame.locator('[data-block-type="hook"] h2').click();
    await expect(page.getByTestId("block-editor")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("hook-title")).toBeFocused({ timeout: 15_000 });
    await expect(page.getByTestId("mobile-tab-blocks")).toHaveAttribute("aria-current", "true");

    // 하단 더보기 시트로 부가 기능(사실 카드·검수 등)에 접근
    await page.getByTestId("mobile-tab-more").click();
    await expect(page.getByTestId("mobile-more-facts")).toBeVisible();
    await page.getByTestId("mobile-more-facts").click();
    await expect(page.getByTestId("mobile-tab-more")).toHaveAttribute("aria-expanded", "false");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});
