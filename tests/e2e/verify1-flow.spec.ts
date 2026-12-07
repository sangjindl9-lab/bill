import fs from "node:fs";
import JSZip from "jszip";
import { expect, test } from "@playwright/test";
import { downloadFromButton, waitForSaved } from "./helpers";
import path from "node:path";

const FRONT = path.join(process.cwd(), "samples", "tumbler-front.png");
const DETAIL = path.join(process.cwd(), "samples", "tumbler-detail.png");

for (const count of [1, 2] as const) {
  test(`검증 1 — 사진 ${count}장: 초안·편집·저장·새로고침·JPG/ZIP 출력`, async ({ page }) => {
    await page.goto("/new");
    await page.setInputFiles(
      "[data-testid=photo-input]",
      count === 1 ? [FRONT] : [FRONT, DETAIL],
    );
    await page.fill("[data-testid=product-title]", `검증1 사진 ${count}장`);
    await page.getByTestId("submit-project").click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{20,}/, { timeout: 60_000 });

    // 초안 만들기 (범위·비용 확인 후)
    await page.getByTestId("tab-blocks").click();
    await page.getByTestId("draft-toggle").click();
    await page.getByTestId("confirm-scope").check();
    await page.getByTestId("run-draft").click();
    await expect(page.getByTestId("toast")).toContainText("초안을 만들었습니다", { timeout: 60_000 });

    // 블록 편집 + 자동 저장
    await page.getByTestId("hero-heading").fill(`검증1 수정 제목 ${count}장`);
    await waitForSaved(page);

    // 새로고침 뒤에도 유지
    await page.reload();
    await expect(page.getByTestId("preview-frame")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("tab-blocks").click();
    await expect(page.getByTestId("hero-heading")).toHaveValue(`검증1 수정 제목 ${count}장`);
    await expect(
      page.frameLocator("[data-testid=preview-frame]").getByText(`검증1 수정 제목 ${count}장`).first(),
    ).toBeVisible();

    // JPG 출력
    await page.getByTestId("tab-export").click();
    const jpg = await downloadFromButton(page, "export-jpg");
    expect(jpg.filename).toMatch(/\.jpg$/);
    expect(fs.statSync(jpg.path).size).toBeGreaterThan(5000);

    // 분할 ZIP 출력
    const zipDownload = await downloadFromButton(page, "export-split");
    expect(zipDownload.filename).toMatch(/\.zip$/);
    const zip = await JSZip.loadAsync(fs.readFileSync(zipDownload.path));
    const images = Object.keys(zip.files).filter((name) => name.endsWith(".jpg"));
    expect(images.length).toBeGreaterThan(0);
    expect(images[0]).toMatch(/_v\d{3}_\d{2}\.jpg$/);
    expect(zip.file("manifest.json")).not.toBeNull();
  });
}
