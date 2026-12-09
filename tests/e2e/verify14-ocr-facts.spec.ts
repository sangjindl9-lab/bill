import { expect, test, type APIRequestContext } from "@playwright/test";
import { addApprovedFact, createProjectViaApi, getBundle, openEditor, syncCookies } from "./helpers";

async function addOcrFact(
  request: APIRequestContext,
  projectId: string,
  fact: { kind: string; label: string; value: string },
) {
  const response = await request.post(`/api/projects/${projectId}/facts`, {
    data: { ...fact, source: "ocr", evidence: "사진 속 글자(OCR)에서 읽은 후보", unit: null },
  });
  expect(response.status(), await response.text()).toBe(201);
}

test.describe("사진 속 글자(OCR) 후보 · 확인할 정보", () => {
  test("OCR 후보가 상품 정보에 뜨고, 승인·사용 안 함으로 충돌이 풀린다", async ({ page, request }) => {
    test.setTimeout(180_000);
    const created = await createProjectViaApi(request, { title: "OCR 타이어 상품" });
    // 필수 항목 승인 → 막는 항목은 모델명 충돌만 남긴다.
    await addApprovedFact(request, created.id, { kind: "sku", label: "SKU", value: "NDP-OCR-1" });
    await addApprovedFact(request, created.id, { kind: "name", label: "상품명", value: "사계절 타이어" });
    await addApprovedFact(request, created.id, { kind: "category", label: "카테고리", value: "자동차용품 > 타이어" });
    await addOcrFact(request, created.id, { kind: "brand", label: "브랜드", value: "Hankook" });
    await addOcrFact(request, created.id, { kind: "model", label: "모델명", value: "Winter i*" });
    await addOcrFact(request, created.id, { kind: "model", label: "모델명", value: "iON" });
    await addOcrFact(request, created.id, { kind: "model", label: "모델명", value: "i*cept" });

    const bundle = await getBundle(request, created.id);
    expect(bundle.review.blockingCount).toBeGreaterThan(0);

    await syncCookies(page, request);
    await openEditor(page, created.id);

    // 1) 상단 막는 항목 배지를 누르면 확인할 정보가 바로 열린다
    const blocking = page.getByTestId("blocking-count");
    await expect(blocking).toBeVisible({ timeout: 30_000 });
    await blocking.click();
    await expect(page.getByTestId("review-panel")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("review-panel")).toContainText("확인할 정보");
    await expect(page.getByTestId("review-panel")).toContainText("판매용으로 내보내기 전에 해결할 것");
    await expect(page.getByTestId("review-panel")).toContainText("모델명 값이 서로 다릅니다");
    await expect(page.getByTestId("review-panel")).toContainText("Winter i*");
    await expect(page.getByTestId("review-panel")).toContainText("i*cept");
    await expect(page.getByTestId("review-panel")).toContainText("브랜드 후보 확인 필요");

    // 2) 상품 정보에서 OCR 후보를 승인 / 사용 안 함으로 정리
    await page.getByTestId("quick-facts").click();
    await expect(page.getByTestId("facts-panel")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("facts-panel")).toContainText("상품 정보");
    await expect(page.getByTestId("ocr-badge-model").first()).toBeVisible();
    await expect(page.getByTestId("ocr-badge-brand")).toContainText("사진 속 글자(OCR)");

    const approveButtons = page.getByTestId("approve-fact-model");
    await approveButtons.nth(1).click(); // iON 승인 → 나머지 모델명 후보는 자동으로 사용 안 함
    await expect
      .poll(async () => {
        const next = await getBundle(request, created.id);
        return next.facts.filter((fact: { kind: string; status: string }) => fact.kind === "model" && fact.status === "approved").length;
      }, { timeout: 30_000 })
      .toBe(1);

    await page.getByTestId("reject-fact-brand").first().click();
    await expect
      .poll(async () => {
        const next = await getBundle(request, created.id);
        return next.facts.find((fact: { kind: string }) => fact.kind === "brand")?.status;
      }, { timeout: 30_000 })
      .toBe("rejected");

    // 3) 충돌·참고 항목이 사라져 막는 항목이 0 이 된다
    const after = await getBundle(request, created.id);
    expect(after.review.issues.some((issue: { key: string }) => issue.key === "collision:model")).toBe(false);
    expect(after.review.issues.some((issue: { code: string }) => issue.code === "candidate_fact" && (issue as { message?: string }).message?.includes("모델명"))).toBe(false);
    await expect(page.getByTestId("blocking-count")).toHaveCount(0, { timeout: 20_000 });
  });
});
