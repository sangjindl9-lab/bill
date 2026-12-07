import { expect, test } from "@playwright/test";
import {
  addApprovedFact,
  createApprovedProjectViaApi,
  createProjectViaApi,
  openEditor,
  runDraftViaApi,
  startWebhookReceiver,
  syncCookies,
} from "./helpers";

test.describe("3차 — 권한·검수 이력·알림·웹훅·게시", () => {
  test("검수자는 반려 사유를 남기고 반려하며, 작업자는 승인할 수 없다", async ({ page, request }) => {
    test.setTimeout(240_000);
    const created = await createProjectViaApi(request, { title: "권한 테스트 상품" });
    await addApprovedFact(request, created.id, { kind: "sku", label: "SKU", value: "ROLE-001" });
    await addApprovedFact(request, created.id, { kind: "name", label: "상품명", value: "권한 테스트 상품" });
    await addApprovedFact(request, created.id, { kind: "category", label: "카테고리", value: "생활용품" });
    await runDraftViaApi(request, created.id, created.photoIds, `draft-${created.id}`);
    const submitted = await request.post(`/api/projects/${created.id}/review`, { data: { action: "submit" } });
    expect(submitted.status(), await submitted.text()).toBe(200);
    await syncCookies(page, request);

    // 알림 센터에 검수 요청이 쌓인다.
    await page.goto("/");
    await expect(page.getByTestId("notification-unread")).toHaveText(/\d+/, { timeout: 30_000 });

    // 검수자로 전환 → 의견 + 반려
    await page.goto("/team");
    await page.getByTestId("switch-reviewer").click();
    await expect(page.getByTestId("current-role")).toContainText("검수자", { timeout: 30_000 });
    await page.goto(`/projects/${created.id}`);
    await page.getByTestId("tab-review").click();
    await page.getByTestId("review-comment-input").fill("상품명 표기를 고쳐 주세요.");
    await page.getByTestId("review-comment-save").click();
    await expect(page.getByTestId("review-comments")).toContainText("상품명 표기를", { timeout: 30_000 });
    await page.getByTestId("review-reject-button").click();
    await expect(page.getByTestId("project-status")).toHaveText("초안", { timeout: 30_000 });
    await expect(page.getByTestId("approval-logs")).toContainText("반려", { timeout: 30_000 });

    // 작업자로 전환 → 승인 시도는 서버가 막는다.
    await page.goto("/team");
    await page.getByTestId("switch-worker").click();
    await expect(page.getByTestId("current-role")).toContainText("작업자", { timeout: 30_000 });
    await page.goto(`/projects/${created.id}`);
    await page.getByTestId("approve-project").click();
    await expect(page.getByTestId("toast")).toContainText("작업자", { timeout: 30_000 });
    await expect(page.getByTestId("project-status")).toHaveText("초안");

    // 관리자로 돌아와 팀원을 추가하고 역할을 바꾼다 → 감사 이력에 남는다.
    await page.goto("/team");
    await expect(page.getByTestId("team-activity")).toContainText("reject", { timeout: 30_000 });
    await page.getByTestId("switch-owner").click();
    await page.getByTestId("invite-name").fill("김검수");
    await page.getByTestId("invite-email").fill("rev-e2e@example.com");
    await page.getByTestId("invite-role").selectOption("worker");
    await page.getByTestId("invite-submit").click();
    await expect(page.getByTestId("team-members")).toContainText("김검수", { timeout: 30_000 });
    await page.getByTestId("member-role-rev-e2e@example.com").selectOption("reviewer");
    await expect(page.getByTestId("team-activity")).toContainText("role_change", { timeout: 30_000 });
  });

  test("샌드박스 게시 → 웹훅 서명 전송 → 이전 버전 복원까지 동작한다", async ({ page, request }) => {
    test.setTimeout(240_000);
    const { id } = await createApprovedProjectViaApi(request, { title: "게시 E2E 텀블러" });
    const receiver = await startWebhookReceiver();
    try {
      const createdWebhook = await request.post("/api/integrations/webhooks", {
        data: { url: receiver.url, events: ["publish.completed"] },
      });
      expect(createdWebhook.status(), await createdWebhook.text()).toBe(201);

      await syncCookies(page, request);
      await openEditor(page, id);
      await page.getByTestId("tab-publish").click();
      await expect(page.getByTestId("publish-checklist")).toContainText("검수 승인");
      await page.getByTestId("publish-button").click();
      await expect(page.getByTestId("publish-history")).toContainText("v1", { timeout: 60_000 });
      await expect(page.getByTestId("toast")).toContainText(/실제 쇼핑몰에는 전송하지 않았습니다/, { timeout: 30_000 });

      await expect
        .poll(() => receiver.received.length, { timeout: 20_000 })
        .toBeGreaterThan(0);
      const delivery = receiver.received[0];
      expect(delivery.signature).toMatch(/^sha256=[0-9a-f]{64}$/);
      expect(JSON.parse(delivery.body).event).toBe("publish.completed");

      await page.getByTestId("rollback-1").click();
      await expect(page.getByTestId("project-status")).toHaveText("검수 필요", { timeout: 30_000 });
      await expect(page.getByTestId("publish-history")).toContainText("복원됨");
    } finally {
      await receiver.close();
    }

    await page.goto("/plans");
    await expect(page.getByTestId("usage-summary")).toContainText("프로젝트");
    await expect(page.getByTestId("plans-page")).toContainText("결제 연동 전");
  });

  test("모바일 390px 에서 연동·요금제 화면이 가로로 넘치지 않는다", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/integrations", "/plans"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} 가로 넘침`).toBeLessThanOrEqual(2);
    }
  });
});
