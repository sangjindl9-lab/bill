import { expect, test } from "@playwright/test";
import {
  addApprovedFact,
  createProjectViaApi,
  getBundle,
  openEditor,
  runDraftViaApi,
  selectBlock,
  syncCookies,
} from "./helpers";

test("검증 2 — 승인값 500→450 변경 시 연관 블록만 재검수, 과거 출력 유지", async ({ page, request }) => {
  const { id, photoIds } = await createProjectViaApi(request, { photos: 2, title: "검증2 텀블러" });
  await syncCookies(page, request);
  await addApprovedFact(request, id, { kind: "sku", label: "SKU", value: "VERIFY2-001" });
  await addApprovedFact(request, id, { kind: "name", label: "상품명", value: "검증2 스테인리스 텀블러" });
  await addApprovedFact(request, id, { kind: "category", label: "카테고리", value: "생활용품 > 텀블러" });
  const capacityId = await addApprovedFact(request, id, { kind: "spec", label: "용량", value: "500", unit: "mL" });
  await runDraftViaApi(request, id, photoIds, `verify2-draft-${Date.now()}`);

  // 변경 전 판매 전 출력(초안)을 만들어 둔다
  const past = await request.post(`/api/projects/${id}/export`, { data: { kind: "jpg", draft: true } });
  expect(past.status(), await past.text()).toBe(201);
  const pastOutputId = ((await past.json()) as { output: { id: string } }).output.id;

  await openEditor(page, id);
  await page.getByTestId("tab-facts").click();
  await page.getByTestId("fact-input-spec").fill("450");
  await page.getByTestId("approve-fact-spec").click();
  await expect(page.getByTestId("toast")).toContainText("재검수", { timeout: 30_000 });

  await selectBlock(page, "spec");
  await expect(page.getByTestId("block-recheck-banner")).toContainText("500");
  await selectBlock(page, "points");
  await expect(page.getByTestId("block-recheck-banner")).toBeVisible();
  await selectBlock(page, "gallery");
  await expect(page.getByTestId("block-recheck-banner")).toHaveCount(0);
  await selectBlock(page, "faq");
  await expect(page.getByTestId("block-recheck-banner")).toHaveCount(0);

  const bundle = await getBundle(request, id);
  const capacity = bundle.facts.find((fact: { id: string }) => fact.id === capacityId);
  expect(capacity.value).toBe("450");
  expect(capacity.previousValue).toBe("500");

  // 과거 출력본은 500mL 스냅샷을 그대로 유지하고 다운로드된다
  const pastOutput = bundle.outputs.find((output: { id: string }) => output.id === pastOutputId);
  const pastSpec = pastOutput.snapshot.blocks.find((block: { type: string }) => block.type === "spec");
  expect(pastSpec.data.rows).toContainEqual({ label: "용량", value: "500 mL" });

  const download = await request.get(`/api/outputs/${pastOutputId}`);
  expect(download.status()).toBe(200);
  expect((await download.body()).length).toBeGreaterThan(1000);

  // 승인은 재검수 항목 때문에 막힌다
  expect(bundle.review.canApprove).toBe(false);
});

test("검증 2 — 텀블러 사진만 넣으면 용량·보온·인증을 만들지 않는다", async ({ request }) => {
  const { id, photoIds } = await createProjectViaApi(request, { photos: 1, title: "검증2 사진만" });
  await runDraftViaApi(request, id, photoIds, `verify2-photo-only-${Date.now()}`);

  const bundle = await getBundle(request, id);
  const text = JSON.stringify(bundle.blocks.map((block: { data: unknown }) => block.data));
  expect(text).not.toContain("용량");
  expect(text).not.toContain("보온");
  expect(text).not.toContain("인증");
  expect(text).not.toMatch(/\d+\s*(mL|ml|L|시간)/);

  const spec = bundle.blocks.find((block: { type: string }) => block.type === "spec");
  expect(spec.data.rows).toEqual([]);

  const review = JSON.stringify(bundle.review.issues);
  expect(review).not.toContain("unapproved_claim");
});
