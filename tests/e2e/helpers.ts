import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type APIRequestContext } from "@playwright/test";

export const SAMPLE_FRONT = path.join(process.cwd(), "samples", "tumbler-front.png");
export const SAMPLE_DETAIL = path.join(process.cwd(), "samples", "tumbler-detail.png");

export function sampleFile(which: "front" | "detail" = "front") {
  const file = which === "front" ? SAMPLE_FRONT : SAMPLE_DETAIL;
  return { name: path.basename(file), mimeType: "image/png", buffer: fs.readFileSync(file) };
}

/** API 로 프로젝트를 만든다 (사진 1장, 필요하면 2장) */
export async function createProjectViaApi(
  request: APIRequestContext,
  options: { photos?: 1 | 2; title?: string; templateId?: string; channelPresetId?: string } = {},
): Promise<{ id: string; photoIds: string[] }> {
  const response = await request.post("/api/projects", {
    multipart: {
      title: options.title ?? "E2E 테스트 상품",
      templateId: options.templateId ?? "living",
      channelPresetId: options.channelPresetId ?? "naver_smartstore",
      photos: sampleFile("front"),
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { project: { id: string } };

  if ((options.photos ?? 1) === 2) {
    const added = await request.post(`/api/projects/${body.project.id}/photos`, {
      multipart: { photo: sampleFile("detail") },
    });
    expect(added.status(), await added.text()).toBe(201);
  }

  const bundle = await getBundle(request, body.project.id);
  return { id: body.project.id, photoIds: bundle.photos.map((photo: { id: string }) => photo.id) };
}

export async function getBundle(request: APIRequestContext, projectId: string): Promise<any> {
  const response = await request.get(`/api/projects/${projectId}`);
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

export async function addApprovedFact(
  request: APIRequestContext,
  projectId: string,
  fact: { kind: string; label: string; value: string; unit?: string | null },
): Promise<string> {
  const created = await request.post(`/api/projects/${projectId}/facts`, {
    data: { ...fact, unit: fact.unit ?? null, source: "seller_input" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const body = (await created.json()) as { fact: { id: string } };
  const approved = await request.patch(`/api/projects/${projectId}/facts/${body.fact.id}`, {
    data: { value: fact.value, approve: true },
  });
  expect(approved.status(), await approved.text()).toBe(200);
  return body.fact.id;
}

export async function runDraftViaApi(request: APIRequestContext, projectId: string, photoIds: string[], key: string) {
  const response = await request.post(`/api/projects/${projectId}/draft`, {
    data: {
      confirmed: true,
      idempotencyKey: key,
      scope: { photoIds, includeFactCandidates: false },
      maxCostKrw: 0,
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

export async function createSampleProject(request: APIRequestContext): Promise<{ id: string; photoIds: string[] }> {
  const response = await request.post("/api/sample");
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { project: { id: string } };
  const bundle = await getBundle(request, body.project.id);
  return { id: body.project.id, photoIds: bundle.photos.map((photo: { id: string }) => photo.id) };
}

/** API 로 만든 소유자 쿠키를 브라우저 컨텍스트에도 복사한다. */
export async function syncCookies(page: Page, request: APIRequestContext): Promise<void> {
  const state = await request.storageState();
  if (state.cookies.length > 0) await page.context().addCookies(state.cookies);
}

/** 에디터의 패널 탭을 연다. 부가 기능은 "더보기" 메뉴를 먼저 연다. */
export async function openPanel(page: Page, tab: string) {
  const primary = ["chat", "blocks", "photos", "export"];
  if (!primary.includes(tab)) {
    await page.getByTestId("tab-more").click();
    await expect(page.getByTestId(`tab-${tab}`)).toBeVisible({ timeout: 10_000 });
  }
  await page.getByTestId(`tab-${tab}`).click();
}

/** 모바일 하단 스위처로 화면을 전환한다. 주 동선이 아닌 패널은 "더보기" 시트를 연다. */
export async function openMobilePanel(page: Page, tab: string) {
  const primary = ["chat", "blocks", "export"];
  if (primary.includes(tab)) {
    await page.getByTestId(`mobile-tab-${tab}`).click();
    return;
  }
  await page.getByTestId("mobile-tab-more").click();
  await expect(page.getByTestId(`mobile-more-${tab}`)).toBeVisible({ timeout: 10_000 });
  await page.getByTestId(`mobile-more-${tab}`).click();
}

export async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByTestId("preview-frame")).toBeVisible({ timeout: 30_000 });
}

export async function waitForSaved(page: Page) {
  await expect(page.getByTestId("save-state")).toHaveText(/자동 저장됨/, { timeout: 10_000 });
}

export async function selectBlock(page: Page, type: string) {
  await page.getByTestId("tab-blocks").click();
  await page.getByTestId(`block-item-${type}`).click();
}

export async function downloadFromButton(page: Page, testId: string): Promise<{ path: string; filename: string }> {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 120_000 }),
    page.getByTestId(testId).click(),
  ]);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  return { path: filePath as string, filename: download.suggestedFilename() };
}

/** 승인까지 끝난 프로젝트 (검수 제출 → 승인) */
export async function createApprovedProjectViaApi(
  request: APIRequestContext,
  options: { photos?: 1 | 2; title?: string; spec?: string } = {},
): Promise<{ id: string; photoIds: string[] }> {
  const created = await createProjectViaApi(request, { photos: options.photos ?? 1, title: options.title ?? "승인된 E2E 상품" });
  await addApprovedFact(request, created.id, { kind: "sku", label: "SKU", value: "E2E-500" });
  await addApprovedFact(request, created.id, { kind: "name", label: "상품명", value: options.title ?? "승인된 E2E 상품" });
  await addApprovedFact(request, created.id, { kind: "category", label: "카테고리", value: "생활용품 > 텀블러" });
  await addApprovedFact(request, created.id, { kind: "spec", label: "용량", value: options.spec ?? "500mL" });
  await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}-${Date.now()}`);
  const submitted = await request.post(`/api/projects/${created.id}/review`, { data: { action: "submit" } });
  expect(submitted.status(), await submitted.text()).toBe(200);
  const approved = await request.post(`/api/projects/${created.id}/review`, { data: { action: "approve" } });
  expect(approved.status(), await approved.text()).toBe(200);
  return created;
}

/** 로컬 웹훅 수신 서버 (SSRF 테스트 예외: NDP_WEBHOOK_ALLOW_LOOPBACK=1) */
export async function startWebhookReceiver(): Promise<{
  url: string;
  received: { body: string; signature: string | null }[];
  close: () => Promise<void>;
}> {
  const http = await import("node:http");
  const received: { body: string; signature: string | null }[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      received.push({ body: Buffer.concat(chunks).toString("utf8"), signature: (req.headers["x-ndp-signature"] as string) ?? null });
      res.writeHead(200);
      res.end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/hook`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
