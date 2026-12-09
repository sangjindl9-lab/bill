import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createProjectViaApi, openEditor, runDraftViaApi, syncCookies, waitForSaved } from "./helpers";

const SHOTS = path.resolve(process.cwd(), "..", "downloads", "bill-v6-verify");

function shot(page: import("@playwright/test").Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  return page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

test.describe("모바일 미리보기 — 흰 화면·무너진 높이", () => {
  test("390px에서 생성 전 새 프로젝트도 미리보기에 사진·상품명·안내가 보인다", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await createProjectViaApi(request, { title: "생성 전 모바일 상품" });
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const frame = page.frameLocator("[data-testid=preview-frame]");

    // 미리보기 상단: 상품명 + 수정·내보내기 바로가기
    await expect(page.getByTestId("preview-toolbar")).toBeVisible();
    await expect(page.getByTestId("preview-title")).toHaveText("생성 전 모바일 상품");
    await expect(page.getByTestId("preview-edit-shortcut")).toBeVisible();
    await expect(page.getByTestId("preview-export-shortcut")).toBeVisible();
    // 스케일 밖에서도 읽히는 안내가 함께 보인다.
    await expect(page.getByTestId("preview-empty-notice")).toContainText("아직 상세페이지 내용이 없어");

    // 흰 화면이 아니라 안내 시트가 실제로 그려진다.
    const empty = frame.getByTestId("preview-empty");
    await expect(empty).toBeVisible({ timeout: 30_000 });
    await expect(empty).toContainText("생성 전 모바일 상품");
    await expect(empty).toContainText("아직 상세페이지 내용이 없습니다");

    // 미리보기 높이가 살아 있어야 한다(무너진 막대가 아니라 내용이 보이는 크기).
    const box = await page.getByTestId("preview-frame").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThan(300);

    // 오버플로 없음
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await shot(page, "mobile-preview-empty.png");

    // 미리보기의 ✏️ 수정 → 직접 편집 화면으로 이어진다.
    await page.getByTestId("preview-edit-shortcut").click();
    await expect(page.getByTestId("mobile-tab-blocks")).toHaveAttribute("aria-current", "true");
    await page.getByTestId("mobile-tab-preview").click();
    await expect(empty).toBeVisible({ timeout: 30_000 });
  });

  test("패널에서 편집해 미리보기가 다시 그려져도 390px 미리보기가 무너지지 않고 본문이 보인다", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await createProjectViaApi(request, { title: "모바일 미리보기 복구 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-mobile-preview-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });
    await shot(page, "mobile-preview-with-blocks.png");

    // 패널로 가서 저장 → iframe 이 숨은 채로 다시 만들어진다(예전 버그: 높이 8px 로 굳음).
    await page.getByTestId("mobile-tab-list").click();
    await page.getByTestId("block-item-hook").click();
    await page.getByTestId("hook-title").fill("패널에서 고친 미리보기 제목");
    await waitForSaved(page);
    await page.getByTestId("mobile-tab-preview").click();

    await expect(page.getByTestId("preview-toolbar")).toBeVisible();
    const box = await page.getByTestId("preview-frame").boundingBox();
    expect(box?.height ?? 0).toBeGreaterThan(300);
    await expect(frame.getByText("패널에서 고친 미리보기 제목")).toBeVisible({ timeout: 30_000 });
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible();
    // 미리보기 맨 위(내용 시작점)에서 시작한다.
    const shellScroll = await page.evaluate(() => document.querySelector(".preview-shell")?.scrollTop ?? -1);
    expect(shellScroll).toBe(0);
    await shot(page, "mobile-preview-after-panel-edit.png");
  });

  test("데스크톱 에디터 회귀 — 4탭+더보기·미리보기·상단 바로가기가 그대로다", async ({ page, request }) => {
    const created = await createProjectViaApi(request, { title: "데스크톱 회귀 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-desktop-regression-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    for (const tab of ["chat", "blocks", "photos", "export"]) {
      await expect(page.getByTestId(`tab-${tab}`)).toBeVisible();
    }
    await page.getByTestId("tab-more").click();
    await expect(page.getByTestId("tab-facts")).toBeVisible();
    await expect(page.getByTestId("tab-review")).toBeVisible();
    await page.getByTestId("tab-more").click();

    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("preview-toolbar")).toBeVisible();
    await expect(page.getByTestId("preview-title")).toHaveText("데스크톱 회귀 상품");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, "desktop-editor-regression.png");
  });
});
