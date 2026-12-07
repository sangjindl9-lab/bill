import fs from "node:fs";
import JSZip from "jszip";
import { expect, test } from "@playwright/test";
import {
  createApprovedProjectViaApi,
  downloadFromButton,
  openEditor,
  sampleFile,
  syncCookies,
} from "./helpers";

test.describe("2차 — 연출 컷·다국어·묶음 출력·일괄 제작", () => {
  test("연출 컷을 만들고 영어 번역본·단위 변환 승인 후 English 묶음 ZIP 을 내려받는다", async ({ page, request }) => {
    test.setTimeout(240_000);
    const { id } = await createApprovedProjectViaApi(request, {
      title: "스테인리스 텀블러 500mL",
      spec: "500mL",
    });
    await syncCookies(page, request);
    await openEditor(page, id);

    // 1) 연출 컷
    await page.getByTestId("tab-photos").click();
    await expect(page.getByTestId("staged-cut-section")).toBeVisible();
    await page.getByTestId("staged-create").click();
    await expect(page.getByTestId("toast")).toContainText(/연출 컷|원본 사진은 변경되지 않았/, { timeout: 90_000 });
    await expect(page.getByTestId("derivative-preview")).toBeVisible();
    await expect(page.getByTestId("photos-panel")).toContainText("연출 컷");

    // 2) 영어 번역본
    await page.getByTestId("tab-locale").click();
    await page.getByTestId("create-locale-en").click();
    await expect(page.getByTestId("locale-status")).toHaveText("초안", { timeout: 60_000 });
    const values = await page.locator('input[data-testid^="locale-field-"]').evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLInputElement).value),
    );
    expect(values.join(" ")).toContain("500mL");

    // 3) 단위 변환은 후보 → 승인
    const conversion = page.getByTestId("conversion-500mL").first();
    await expect(conversion).toBeVisible();
    await expect(page.getByTestId("locale-panel")).toContainText("16.9 fl oz");
    await conversion.click();
    await expect(page.getByTestId("toast")).toContainText(/단위 변환을 승인/, { timeout: 30_000 });

    await page.getByTestId("locale-submit").click();
    await expect(page.getByTestId("locale-status")).toHaveText("검수 필요", { timeout: 30_000 });
    await page.getByTestId("locale-approve").click();
    await expect(page.getByTestId("locale-status")).toHaveText("승인", { timeout: 30_000 });

    // 4) English 묶음 ZIP
    await page.getByTestId("tab-export").click();
    await page.getByTestId("export-locale").selectOption("en");
    const download = await downloadFromButton(page, "export-bundle");
    expect(download.filename).toMatch(/_bundle_en_v\d{3}\.zip$/);
    const zip = await JSZip.loadAsync(fs.readFileSync(download.path));
    const names = Object.keys(zip.files);
    expect(names).toContain("thumbnail_1x1.jpg");
    expect(names).toContain("detail_full.jpg");
    expect(names).toContain("keywords.txt");
    expect(names).toContain("product_info_notice.html");
    const keywords = await zip.file("keywords.txt")!.async("string");
    expect(keywords).toContain("보장");
    const manifest = JSON.parse(await zip.file("bundle_manifest.json")!.async("string"));
    expect(manifest.locale).toBe("en");
    expect(JSON.stringify(manifest.notice)).toContain("fl oz");
  });

  test("CSV·사진을 올려 일괄 작업을 만들고 행을 실행해 프로젝트를 연다", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/batch");
    const csv = ["SKU,상품명,브랜드,카테고리,규격", "E2E-B01,일괄 텀블러,이음,생활용품,500mL"].join("\n");
    await page.getByTestId("batch-file").setInputFiles({
      name: "batch.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
    });
    await page.getByTestId("batch-photos").setInputFiles({
      name: "E2E-B01.png",
      mimeType: "image/png",
      buffer: (await sampleFile("front")).buffer,
    });
    await page.getByTestId("batch-name").fill("E2E 일괄");
    await page.getByTestId("batch-create").click();
    await expect(page.getByTestId("batch-mapping")).toContainText("SKU", { timeout: 60_000 });
    await expect(page.getByTestId("batch-mapping")).toContainText("상품명");
    await expect(page.getByTestId("batch-rows")).toContainText("E2E-B01");
    await page.getByTestId("batch-run-next").click();
    await expect(page.getByTestId("batch-summary")).toContainText("완료 1", { timeout: 120_000 });
    const openLink = page.getByTestId("batch-open-0");
    await expect(openLink).toBeVisible();
    await openLink.click();
    await expect(page.getByTestId("preview-frame")).toBeVisible({ timeout: 60_000 });
  });

  test("모바일 390px 에서 일괄·팀 화면이 가로로 넘치지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/batch", "/team", "/plans"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} 가로 넘침`).toBeLessThanOrEqual(2);
    }
  });
});
