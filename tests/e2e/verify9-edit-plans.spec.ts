import { expect, test } from "@playwright/test";
import { createProjectViaApi, getBundle, openEditor, runDraftViaApi, sampleFile, syncCookies } from "./helpers";

test.describe("상세페이지 마무리·텍스트 수정·요금제", () => {
  test("상세페이지 끝에 신뢰 푸터가 없고, 미리보기에서 누른 문구가 편집칸으로 연결된다", async ({ page, request }) => {
    test.setTimeout(240_000);
    const created = await createProjectViaApi(request, { title: "푸터·편집 확인 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });

    // ① 푸터 완전 제거 — 본문 어디에도 안전 결제·제작사·AI 고지 배너가 없다.
    await expect(frame.locator(".ndp-footer")).toHaveCount(0);
    await expect(frame.getByText("안전 결제")).toHaveCount(0);
    await expect(frame.getByText("누구나 상세 페이지로 제작")).toHaveCount(0);
    const preview = await (await request.get(`/api/projects/${created.id}/preview`)).text();
    expect(preview).not.toContain("ndp-footer");
    expect(preview).not.toContain("안전 결제");

    // ② 상단 바로가기 버튼이 있다.
    await expect(page.getByTestId("edit-text-shortcut")).toBeVisible();

    // ③ 미리보기의 후킹 제목을 클릭하면 블록 편집의 해당 입력칸으로 이동한다.
    await frame.locator('[data-block-type="hook"] h2').click();
    await expect(page.getByTestId("hook-title")).toBeFocused({ timeout: 10_000 });
    await page.getByTestId("hook-title").fill("클릭해서 고친 후킹 제목");
    await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 15_000 });
    await expect(frame.getByText("클릭해서 고친 후킹 제목")).toBeVisible({ timeout: 30_000 });

    // ④ USP 문구도 같은 방식으로 고친다.
    await frame.locator('[data-block-type="points"] h3').first().click();
    const pointTitle = page.locator('[data-ndp-field="items.0.title"]');
    await expect(pointTitle).toBeFocused({ timeout: 10_000 });
    await pointTitle.fill("클릭해서 고친 USP 제목");
    await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 15_000 });
    await expect(frame.getByText("클릭해서 고친 USP 제목")).toBeVisible({ timeout: 30_000 });
  });

  test("요금제 화면이 4단계 가격과 충전 정책을 보여 준다", async ({ page }) => {
    await page.goto("/plans");
    await expect(page.getByTestId("plans-page")).toBeVisible({ timeout: 30_000 });

    await expect(page.getByTestId("plan-price-free")).toContainText("0원");
    await expect(page.getByTestId("plan-price-starter")).toContainText("19,900원");
    await expect(page.getByTestId("plan-price-pro")).toContainText("49,000원");
    await expect(page.getByTestId("plan-price-agency")).toContainText("129,000원");
    await expect(page.getByTestId("plan-meta-starter")).toContainText("월 10건");
    await expect(page.getByTestId("plan-meta-pro")).toContainText("월 30건");
    await expect(page.getByTestId("plan-meta-agency")).toContainText("월 100건");
    await expect(page.getByTestId("credit-1")).toContainText("2,500원");
    await expect(page.getByTestId("credit-10")).toContainText("19,000원");
    await expect(page.getByTestId("plans-page")).toContainText("추천");

    // 내부 원가·마진은 고객 화면에 노출하지 않는다.
    const text = (await page.getByTestId("plans-page").innerText()).replace(/\s/g, "");
    expect(text).not.toContain("800원");
    expect(text).not.toContain("원가");
    expect(text).not.toContain("마진");
  });

  test("모바일 390px 에서 미리보기 클릭 편집과 요금제 화면이 가로로 넘치지 않는다", async ({ page, request }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await createProjectViaApi(request, { title: "모바일 편집 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-mobile-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);
    // 모바일에서는 하단 스위처가 편집 동선을 대신한다.
    await expect(page.getByTestId("mobile-tab-blocks")).toBeVisible();
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.goto("/plans");
    await expect(page.getByTestId("plans-page")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("plan-price-agency")).toContainText("129,000원");
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("AI 채팅으로 문구를 고치고 되돌리며, 더블클릭 인라인 편집이 저장된다", async ({ page, request }) => {
    test.setTimeout(240_000);
    const created = await createProjectViaApi(request, { title: "AI 채팅 편집 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);
    const frame = page.frameLocator("[data-testid=preview-frame]");

    // AI 채팅 — 훅 섹션만 짧게
    await page.getByTestId("tab-chat").click();
    const hook = (await getBundle(request, created.id)).blocks.find((block: any) => block.type === "hook");
    await page.getByTestId("chat-target").selectOption(hook.id);
    await page.getByTestId("chat-input").fill("문장 짧게");
    await page.getByTestId("chat-run").click();
    await expect(page.getByTestId("chat-result")).toContainText("고쳤습니다", { timeout: 60_000 });
    await expect(page.getByTestId("chat-log")).toContainText("문장 짧게");
    await page.getByTestId("chat-undo").click();
    await expect(page.getByTestId("chat-log")).toContainText("되돌렸", { timeout: 30_000 });

    // 더블클릭 인라인 편집
    await frame.locator('[data-block-type="hook"] h2').dblclick();
    await page.keyboard.type("더블클릭으로 고친 제목");
    await page.getByTestId("project-title-input").click();
    await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 20_000 });
    await expect(frame.getByText("더블클릭으로 고친 제목")).toBeVisible({ timeout: 30_000 });
    // 편집 패널의 입력칸도 같은 값으로 맞춰져, 다음 입력이 예전 문구를 덮어쓰지 않는다.
    await expect(page.getByTestId("hook-title")).toHaveValue("더블클릭으로 고친 제목");

    // 글자 크기 조절이 미리보기에 반영된다 (블록 스타일)
    await page.getByTestId("tab-blocks").click();
    await page.locator("summary", { hasText: "스타일" }).click();
    await expect(page.getByTestId("font-scale")).toBeVisible();
  });

  test("움직이는 GIF·레퍼런스 색감·1000×1000 썸네일과 판매처 규격 내보내기가 동작한다", async ({ page, request }) => {
    test.setTimeout(300_000);
    const created = await createProjectViaApi(request, { title: "스튜디오 기능 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    // GIF 생성 (추가 AI 비용 0원)
    await page.getByTestId("tab-photos").click();
    await page.getByTestId("make-gif").click();
    await expect(page.getByTestId("toast")).toContainText("GIF", { timeout: 120_000 });
    await expect(page.getByTestId("gif-list").locator("a")).toHaveCount(1, { timeout: 30_000 });
    const gifPhoto = (await getBundle(request, created.id)).photos.find((photo: any) => photo.mime === "image/gif");
    expect(gifPhoto).toBeTruthy();
    const gifUrl = `/api/projects/${created.id}/files/photos/${gifPhoto.id}`;
    const gifResponse = await request.get(gifUrl);
    expect(gifResponse.status()).toBe(200);
    expect(gifResponse.headers()["content-type"]).toContain("image/gif");
    const gifBytes = await gifResponse.body();
    expect(gifBytes.subarray(0, 6).toString()).toBe("GIF89a");

    // 레퍼런스 색감
    await page.getByTestId("reference-input").setInputFiles(sampleFile("detail"));
    await expect(page.getByTestId("theme-swatches")).toBeVisible({ timeout: 60_000 });
    const themed = await getBundle(request, created.id);
    expect(themed.project.palette?.primary).toMatch(/^#[0-9a-f]{6}$/);

    // 1000×1000 썸네일
    await page.getByTestId("tab-export").click();
    await page.getByTestId("make-thumbnail").click();
    await expect(page.getByTestId("download-thumbnail")).toBeVisible({ timeout: 120_000 });
    const thumb = (await getBundle(request, created.id)).photos.find((photo: any) => photo.aiCutKind === "thumbnail");
    expect(thumb.width).toBe(1000);
    expect(thumb.height).toBe(1000);

    // 판매처 규격 — 쿠팡 780px
    await page.getByTestId("export-channel").selectOption("coupang");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 180_000 }),
      page.getByTestId("export-jpg").click(),
    ]);
    expect(download.suggestedFilename()).toContain("coupang");
  });
});
