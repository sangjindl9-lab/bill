import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { expect, test } from "@playwright/test";
import {
  addApprovedFact,
  createProjectViaApi,
  downloadFromButton,
  getBundle,
  openEditor,
  runDraftViaApi,
  syncCookies,
} from "./helpers";

const DETAIL = path.join(process.cwd(), "samples", "tumbler-detail.png");

test.describe("검증 6 — 모바일(390px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

  test("모바일에서 사진 추가·검수·다운로드가 된다", async ({ page, request }) => {
    const { id } = await createProjectViaApi(request, { photos: 1, title: "검증6 모바일" });
    await syncCookies(page, request);
    await openEditor(page, id);

    await page.getByTestId("mobile-tab-photos").click();
    await page.setInputFiles("[data-testid=add-photo-input]", DETAIL);
    await expect(page.getByTestId("toast")).toContainText("사진을 추가했습니다", { timeout: 30_000 });

    const bundle = await getBundle(request, id);
    expect(bundle.photos).toHaveLength(2);

    // 모바일에서 초안 만들기 → 검수 → 다운로드
    await page.getByTestId("mobile-tab-blocks").click();
    await page.getByTestId("draft-toggle").click();
    await page.getByTestId("confirm-scope").check();
    await page.getByTestId("run-draft").click();
    await expect(page.getByTestId("toast")).toContainText("초안을 만들었습니다", { timeout: 60_000 });

    await page.getByTestId("mobile-tab-review").click();
    await expect(page.getByTestId("issue-missing_required_fact").first()).toBeVisible();
    await expect(page.getByTestId("review-approve-button")).toBeDisabled();

    await page.getByTestId("mobile-tab-export").click();
    const jpg = await downloadFromButton(page, "export-jpg");
    expect(jpg.filename).toMatch(/_ko_naver_smartstore_v\d{3}_01\.jpg$/);
    expect(fs.statSync(jpg.path).size).toBeGreaterThan(5000);
  });
});

test("검증 6 — 긴 한글 표는 블록 경계에서만 나뉘고 HTML ZIP은 오프라인으로 열린다", async ({ request }) => {
  const { id, photoIds } = await createProjectViaApi(request, { photos: 1, title: "검증6 긴 표" });
  await addApprovedFact(request, id, { kind: "sku", label: "SKU", value: "LONG-006" });
  await addApprovedFact(request, id, { kind: "name", label: "상품명", value: "검증6 긴 표 상품" });
  await addApprovedFact(request, id, { kind: "category", label: "카테고리", value: "생활용품 > 텀블러" });
  for (let index = 1; index <= 24; index++) {
    await addApprovedFact(request, id, {
      kind: "spec",
      label: `확인 항목 ${index}`,
      value: `아주 긴 한국어 설명 값 ${index} — 이 문장은 표 행 중간에서 잘리면 안 됩니다`,
    });
  }
  await runDraftViaApi(request, id, photoIds, `verify6-long-${Date.now()}`);

  const split = await request.post(`/api/projects/${id}/export`, {
    data: { kind: "split_zip", draft: true, maxHeight: 1200 },
  });
  expect(split.status(), await split.text()).toBe(201);
  const splitOutput = (await split.json()) as { output: { id: string; filename: string } };
  const splitFile = await request.get(`/api/outputs/${splitOutput.output.id}`);
  const splitZip = await JSZip.loadAsync(Buffer.from(await splitFile.body()));
  const manifest = JSON.parse(await splitZip.file("manifest.json")!.async("string")) as {
    pages: { file: string; height: number; oversized: boolean; blocks: { id: string }[] }[];
  };
  const bundle = await getBundle(request, id);
  const visibleBlocks = bundle.blocks.filter((block: { visible: boolean }) => block.visible);

  const seen: string[] = [];
  for (const page of manifest.pages) {
    expect(splitZip.file(page.file)).not.toBeNull();
    seen.push(...page.blocks.map((block) => block.id));
    if (!page.oversized) expect(page.height).toBeLessThanOrEqual(1200);
  }
  expect(seen.sort()).toEqual(visibleBlocks.map((block: { id: string }) => block.id).sort());
  expect(new Set(seen).size).toBe(seen.length);

  const spec = visibleBlocks.find((block: { type: string }) => block.type === "spec");
  const pagesWithSpec = manifest.pages.filter((page) => page.blocks.some((block) => block.id === spec.id));
  expect(pagesWithSpec).toHaveLength(1);
  const specImage = await splitZip.file(pagesWithSpec[0].file)!.async("nodebuffer");
  const meta = await sharp(specImage).metadata();
  expect(meta.width).toBe(848);
  expect(meta.height).toBeGreaterThan(1200);

  // HTML ZIP: 외부 접속 없이 열린다
  const html = await request.post(`/api/projects/${id}/export`, { data: { kind: "html_zip", draft: true } });
  expect(html.status(), await html.text()).toBe(201);
  const htmlOutput = (await html.json()) as { output: { id: string } };
  const htmlFile = await request.get(`/api/outputs/${htmlOutput.output.id}`);
  const htmlZip = await JSZip.loadAsync(Buffer.from(await htmlFile.body()));
  const indexHtml = await htmlZip.file("index.html")!.async("string");
  expect(indexHtml).not.toMatch(/https?:\/\//);
  expect(indexHtml).not.toMatch(/<script/);
  expect(indexHtml).toContain("누구나 상세 페이지");
  const imageFiles = Object.keys(htmlZip.files).filter((name) => name.startsWith("images/") && !name.endsWith("/"));
  expect(imageFiles.length).toBeGreaterThan(0);
  expect(indexHtml).toContain("images/photo-");
});
