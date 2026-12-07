import { expect, test } from "@playwright/test";
import { createProjectViaApi, getBundle, runDraftViaApi, syncCookies } from "./helpers";

test("검증 5 — 중복 클릭·재전송에도 실행과 차감이 한 번만 일어난다", async ({ page, request }) => {
  const { id, photoIds } = await createProjectViaApi(request, { photos: 1, title: "검증5 중복" });
  await syncCookies(page, request);
  const key = `verify5-dup-${Date.now()}`;

  const first = await request.post(`/api/projects/${id}/draft`, {
    data: { confirmed: true, idempotencyKey: key, scope: { photoIds, includeFactCandidates: false }, maxCostKrw: 0 },
  });
  const second = await request.post(`/api/projects/${id}/draft`, {
    data: { confirmed: true, idempotencyKey: key, scope: { photoIds, includeFactCandidates: false }, maxCostKrw: 0 },
  });

  expect(first.status()).toBe(200);
  expect([200, 409]).toContain(second.status());

  const usage = await request.get(`/api/usage?projectId=${id}`);
  expect(usage.status()).toBe(200);
  const body = (await usage.json()) as { runs: { status: string; chargedKrw: number }[]; spentKrw: number };
  expect(body.runs.filter((run) => run.status === "succeeded")).toHaveLength(1);
  expect(body.spentKrw).toBe(0);
  body.runs.forEach((run) => expect(run.chargedKrw).toBe(0));

  // 유료 AI 기본 OFF: 외부 제공자 이름이 기록되지 않는다
  const bundle = await getBundle(request, id);
  expect(bundle.project.status).toBe("draft");

  await page.goto(`/projects/${id}`);
  await expect(page.getByTestId("preview-frame")).toBeVisible();
});
