import { expect, test } from "@playwright/test";
import { createSampleProject, getBundle, openEditor, selectBlock, syncCookies, waitForSaved } from "./helpers";

test("검증 3 — 선택 블록 AI 수정은 다른 블록·승인 사실을 바꾸지 않는다", async ({ page, request }) => {
  const { id } = await createSampleProject(request);
  await syncCookies(page, request);
  const before = await getBundle(request, id);
  const pointsBefore = JSON.stringify(before.blocks.find((block: { type: string }) => block.type === "points").data);
  const factsBefore = JSON.stringify(before.facts.map((fact: { id: string; value: string; status: string }) => [fact.id, fact.value, fact.status]));
  const specBefore = JSON.stringify(before.blocks.find((block: { type: string }) => block.type === "spec").data);

  await openEditor(page, id);
  await selectBlock(page, "hero");
  await page.getByTestId("ai-instruction").fill("첫 제목만 15자 이내로");
  await page.getByTestId("run-block-ai").click();
  await expect(page.getByTestId("ai-proposal")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("apply-proposal").click();
  await expect(page.getByTestId("toast")).toContainText("적용했습니다", { timeout: 30_000 });
  await waitForSaved(page);

  const after = await getBundle(request, id);
  const hero = after.blocks.find((block: { type: string }) => block.type === "hero");
  expect(hero.data.heading.length).toBeLessThanOrEqual(15);
  expect(JSON.stringify(after.blocks.find((block: { type: string }) => block.type === "points").data)).toBe(pointsBefore);
  expect(JSON.stringify(after.blocks.find((block: { type: string }) => block.type === "spec").data)).toBe(specBefore);
  expect(JSON.stringify(after.facts.map((fact: { id: string; value: string; status: string }) => [fact.id, fact.value, fact.status]))).toBe(factsBefore);
});

test("검증 3 — 템플릿 복제 시 이전 상품 사진·SKU·사양이 따라오지 않는다", async ({ request }) => {
  const { id } = await createSampleProject(request);
  const source = await getBundle(request, id);
  expect(source.photos.length).toBe(2);
  expect(source.facts.some((fact: { kind: string }) => fact.kind === "sku")).toBe(true);

  const duplicated = await request.post(`/api/projects/${id}/duplicate`);
  expect(duplicated.status(), await duplicated.text()).toBe(201);
  const copy = await getBundle(request, (await duplicated.json()).project.id);

  expect(copy.photos).toHaveLength(0);
  expect(copy.facts).toHaveLength(0);
  const hero = copy.blocks.find((block: { type: string }) => block.type === "hero");
  expect(hero.data.heading).toBe("상품명 미확인");
  expect(hero.data.imagePhotoId).toBeNull();
  const spec = copy.blocks.find((block: { type: string }) => block.type === "spec");
  expect(spec.data.rows).toEqual([]);
  expect(copy.blocks).toHaveLength(source.blocks.length);
});
