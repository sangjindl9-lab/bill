import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { SAMPLE_FRONT, createProjectViaApi, getBundle, openEditor, openPanel, runDraftViaApi, syncCookies } from "./helpers";

const sampleFile = { name: "banner-sample.png", mimeType: "image/png", buffer: fs.readFileSync(SAMPLE_FRONT) };

test.describe("고정 배너 보관함·자동/수동 첨부", () => {
  test("보관함에 올린 배너가 새 페이지에 자동 첨부되고, 에디터에서 상단·하단에 붙이며, AI 초안을 다시 만들어도 유지된다", async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000);
    // API 로 먼저 소유자 쿠키를 만들고 브라우저와 공유한다 (같은 보관함을 보도록).
    await createProjectViaApi(request, { title: "쿠키 준비 상품" });
    await syncCookies(page, request);

    // 1) 보관함에서 배너 올리기 (자동 첨부 ON, 상단 고정)
    await page.goto("/banners");
    await expect(page.getByTestId("banners-page")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("banner-file").setInputFiles(sampleFile);
    await page.getByTestId("banner-name").fill("E2E 상단 이벤트 배너");
    await page.getByTestId("banner-position").selectOption("top");
    await page.getByTestId("banner-save").click();
    await expect(page.getByTestId("banners-notice")).toContainText("저장했습니다", { timeout: 30_000 });
    await expect(page.getByTestId("banner-item-0")).toBeVisible();
    await expect(page.getByTestId("banner-name-0")).toHaveValue("E2E 상단 이벤트 배너");

    // 2) 자동 첨부 ON 이므로 새 프로젝트에 상단 배너가 자동으로 붙는다
    const autoProject = await createProjectViaApi(request, { title: "자동 첨부 상품" });
    const autoBundle = await getBundle(request, autoProject.id);
    expect(autoBundle.blocks[0].type).toBe("banner");
    expect(autoBundle.blocks[0].data.position).toBe("top");
    expect(autoBundle.photos.some((photo: { role: string }) => photo.role === "banner")).toBe(true);

    await openEditor(page, autoProject.id);
    const frame = page.frameLocator("[data-testid=preview-frame]");
    await expect(frame.locator('[data-block-type="banner"]')).toHaveCount(1, { timeout: 30_000 });
    await expect(frame.locator('[data-block-type="banner"] img')).toBeVisible();

    // 3) 에디터 블록 패널에서 두 번째 배너(자동 첨부 OFF)를 하단에 첨부
    const created = await request.post("/api/banners", {
      multipart: {
        name: "E2E 하단 공지 배너",
        position: "bottom",
        autoAttach: "false",
        image: sampleFile,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const manualBanner = (await created.json()) as { banner: { id: string } };

    await openPanel(page, "blocks");
    const panel = page.getByTestId("banner-attach-panel");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(`attach-banner-bottom-${manualBanner.banner.id}`).click();

    await expect
      .poll(async () => (await getBundle(request, autoProject.id)).blocks.length, { timeout: 30_000 })
      .toBeGreaterThan(autoBundle.blocks.length);
    const bundle = await getBundle(request, autoProject.id);
    const banners = bundle.blocks.filter((block: { type: string }) => block.type === "banner");
    expect(banners).toHaveLength(2);
    expect(banners[banners.length - 1].data.position).toBe("bottom");
    await expect(frame.locator('[data-block-type="banner"]')).toHaveCount(2, { timeout: 30_000 });

    // 4) AI 초안을 다시 만들어도 붙여 둔 배너는 그대로 남는다
    const beforeDraft = bundle.blocks.filter((block: { type: string }) => block.type === "banner").length;
    await runDraftViaApi(request, autoProject.id, autoProject.photoIds, `banner-draft-${autoProject.id}`);
    const regenerated = await getBundle(request, autoProject.id);
    const afterDraft = regenerated.blocks.filter((block: { type: string }) => block.type === "banner").length;
    expect(afterDraft).toBe(beforeDraft);
    expect(regenerated.blocks[0].type).toBe("banner");

    // 5) 보관함에서 지워도 이미 만든 페이지의 배너 이미지는 남는다
    const removed = await request.delete(`/api/banners/${manualBanner.banner.id}`);
    expect(removed.status()).toBe(200);
    const afterDelete = await getBundle(request, autoProject.id);
    expect(afterDelete.blocks.filter((block: { type: string }) => block.type === "banner")).toHaveLength(2);
    const bannerPhoto = afterDelete.photos.find((photo: { role: string }) => photo.role === "banner");
    const image = await request.get(`/api/projects/${autoProject.id}/files/photos/${bannerPhoto.id}`);
    expect(image.status()).toBe(200);
  });
});
