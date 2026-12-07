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
