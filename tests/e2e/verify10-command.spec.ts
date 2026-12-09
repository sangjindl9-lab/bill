import { expect, test } from "@playwright/test";
import { createProjectViaApi, getBundle, openEditor, runDraftViaApi, syncCookies } from "./helpers";

/** 블록 순서·숨김·문구·스타일을 화면에서 바로 읽어 오는 도우미 */
async function blockOrder(page: import("@playwright/test").Page): Promise<string[]> {
  const frame = page.frameLocator("[data-testid=preview-frame]");
  await expect(frame.locator('[data-block-type="hook"]').first()).toBeVisible({ timeout: 30_000 });
  return frame.locator("[data-block-type]").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-block-type") ?? ""),
  );
}

test.describe("통합 AI 명령 + 수동 배치 편집", () => {
  test("AI 한 번의 명령으로 색상·배치·글자 크기가 함께 바뀌고, 되돌리기로 전부 복구된다", async ({ page, request }) => {
    test.setTimeout(300_000);
    const created = await createProjectViaApi(request, { title: "통합 명령 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const before = await getBundle(request, created.id);
    const beforeOrder: string[] = before.blocks.map((block: { type: string }) => block.type);

    await page.getByTestId("tab-chat").click();
    await expect(page.getByTestId("quick-ai-command")).toBeVisible();
    await page
      .getByTestId("chat-input")
      .fill("전체 색감을 다크 네이비와 골드로 바꾸고, 사용법을 맨 위로 올리고, 스펙표 글자를 크게 가운데 정렬해줘");
    await page.getByTestId("chat-run").click();

    await expect(page.getByTestId("chat-result")).toContainText("실행했습니다", { timeout: 60_000 });
    await expect(page.getByTestId("chat-change-list")).toContainText("색감");
    await expect(page.getByTestId("chat-change-list")).toContainText("배치");
    await expect(page.getByTestId("chat-change-list")).toContainText("스타일");

    const after = await getBundle(request, created.id);
    expect(after.project.palette?.accent).toBe("#C8A165");
    expect(after.project.palette?.background).toBe("#0F1420");
    const order = after.blocks.map((block: { type: string }) => block.type);
    expect(order[0]).toBe("usage");
    const spec = after.blocks.find((block: { type: string }) => block.type === "spec");
    expect(spec.style.fontScale).toBe(1.25);
    expect(spec.style.align).toBe("center");

    // 미리보기에도 다크 배경이 적용된다.
    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator(".ndp-dark")).toHaveCount(1, { timeout: 30_000 });
    const specAlign = await frame
      .locator('[data-block-type="spec"]')
      .evaluate((node) => (node as HTMLElement).style.textAlign);
    expect(specAlign).toBe("center");

    // 되돌리기 → 색감·순서·글자 크기 모두 원래대로
    await page.getByTestId("chat-undo").click();
    await expect(page.getByTestId("chat-log")).toContainText("되돌렸", { timeout: 30_000 });
    const reverted = await getBundle(request, created.id);
    expect(reverted.project.palette ?? null).toBeNull();
    const revertedOrder = reverted.blocks.map((block: { type: string }) => block.type);
    expect(revertedOrder).toEqual(beforeOrder);
    const revertedSpec = reverted.blocks.find((block: { type: string }) => block.type === "spec");
    expect(revertedSpec.style.fontScale ?? 1).toBe(1);
    expect(revertedSpec.style.align).toBe("left");
  });

  test("AI 없이 블록 순서·숨김·복제·삭제·텍스트·스타일을 클릭으로 바꾼다", async ({ page, request }) => {
    test.setTimeout(240_000);
    page.setDefaultTimeout(20_000);
    const created = await createProjectViaApi(request, { title: "수동 편집 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    const before = await getBundle(request, created.id);
    const beforeOrder = before.blocks.map((block: { type: string }) => block.type);
    await expect(page.getByTestId("block-up-spec")).toBeVisible({ timeout: 30_000 });

    // ① 순서: 스펙을 한 칸 위로
    await page.getByTestId("block-up-spec").click();
    await expect
      .poll(async () => (await getBundle(request, created.id)).blocks.map((block: { type: string }) => block.type).join(","), {
        timeout: 20_000,
      })
      .not.toBe(beforeOrder.join(","));
    const moved = await getBundle(request, created.id);
    const movedOrder = moved.blocks.map((block: { type: string }) => block.type);
    expect(movedOrder.indexOf("spec")).toBe(beforeOrder.indexOf("spec") - 1);
    expect(await blockOrder(page)).toEqual(movedOrder);

    // ② 숨김: FAQ 를 숨기면 미리보기에서 사라진다
    await page.getByTestId("block-eye-faq").click();
    await expect
      .poll(async () => (await getBundle(request, created.id)).blocks.find((block: { type: string }) => block.type === "faq").visible, {
        timeout: 20_000,
      })
      .toBe(false);
    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="faq"]')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("block-row-faq")).toContainText("숨김");

    // 다시 보이기
    await page.getByTestId("block-eye-faq").click();
    await expect(frame.locator('[data-block-type="faq"]')).toHaveCount(1, { timeout: 30_000 });

    // ③ 복제 → 블록 수가 는다
    await page.getByTestId("block-copy-points").click();
    await expect
      .poll(async () => (await getBundle(request, created.id)).blocks.length, { timeout: 20_000 })
      .toBe(before.blocks.length + 1);

    // ④ 삭제 → 다시 줄어든다
    await page.getByTestId("block-del-points").last().click();
    await expect
      .poll(async () => (await getBundle(request, created.id)).blocks.length, { timeout: 20_000 })
      .toBe(before.blocks.length);

    // ⑤ 텍스트: 패널에서 고치면 미리보기에 반영된다 (표지 제목)
    await page.getByTestId("block-item-hero").click();
    await page.getByTestId("hero-heading").fill("수동으로 고친 표지 제목");
    await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 20_000 });
    await expect(frame.getByText("수동으로 고친 표지 제목")).toBeVisible({ timeout: 30_000 });

    // ⑥ 스타일: 가운데 정렬·여백 넓게
    await page.locator("summary", { hasText: "스타일" }).click();
    await page.getByTestId("style-align-center").click();
    await page.getByTestId("style-padding-80").click();
    await expect
      .poll(
        async () => {
          const bundle = await getBundle(request, created.id);
          const block = bundle.blocks.find((item: { type: string }) => item.type === "hero");
          return `${block.style.align}:${block.style.paddingY}`;
        },
        { timeout: 20_000 },
      )
      .toBe("center:80");

    // ⑦ 사진 배치: 표지를 카드형으로
    await page.getByTestId("block-item-hero").click();
    await page.getByTestId("style-image-card").click();
    await expect
      .poll(
        async () => {
          const bundle = await getBundle(request, created.id);
          return bundle.blocks.find((item: { type: string }) => item.type === "hero").style.imageLayout ?? "cover";
        },
        { timeout: 20_000 },
      )
      .toBe("card");
    await expect(frame.locator(".hero-card")).toHaveCount(1, { timeout: 30_000 });

    // ⑧ 전체 색감 프리셋도 AI 없이 적용된다
    await page.locator("summary", { hasText: "전체 색감" }).click();
    await page.getByTestId("palette-preset-다크 네이비 + 골드").click();
    await expect
      .poll(async () => (await getBundle(request, created.id)).project.palette?.accent ?? null, { timeout: 20_000 })
      .toBe("#C8A165");
  });

  test("390px 모바일에서도 AI 명령·블록 도구가 넘치지 않고 동작한다", async ({ page, request }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await createProjectViaApi(request, { title: "모바일 명령 상품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-mobile-${created.id}`);
    await syncCookies(page, request);
    await openEditor(page, created.id);

    // 모바일은 한 번에 한 화면만 보인다: 먼저 블록 목록 화면으로 전환한다.
    await page.getByTestId("mobile-tab-list").click();
    await expect(page.getByTestId("block-up-hook")).toBeVisible({ timeout: 30_000 });
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByTestId("mobile-tab-chat").click();
    await page.getByTestId("chat-input").fill("FAQ 섹션을 숨겨줘");
    await page.getByTestId("chat-run").click();
    await expect(page.getByTestId("chat-result")).toContainText("숨김", { timeout: 60_000 });

    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const bundle = await getBundle(request, created.id);
    expect(bundle.blocks.find((block: { type: string }) => block.type === "faq").visible).toBe(false);
  });
});
