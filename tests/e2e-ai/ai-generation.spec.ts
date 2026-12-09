import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { MOCK_ANALYSIS } from "@/lib/ai/mock";

/**
 * AI 생성 E2E — 외부 유료 호출 없음(NDP_AI_MOCK=1).
 * 사진 1장만 올리고 텍스트를 하나도 입력하지 않아도 페이지가 완성되는지 확인한다.
 */

const PHOTO = path.join(process.cwd(), "samples", "tumbler-front.png");

test("사진 1장·텍스트 입력 없이 6단계가 모두 완료되고 AI 컷 4장이 붙는다", async ({ request }) => {
  const created = await request.post("/api/projects", {
    multipart: {
      photos: { name: "tumbler-front.png", mimeType: "image/png", buffer: fs.readFileSync(PHOTO) },
      title: "",
      templateId: "fashion",
      channelPresetId: "naver_smartstore",
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { project } = (await created.json()) as { project: { id: string; title: string } };

  for (const step of ["analyze", "copy", "hero", "usage", "detail", "extra"] as const) {
    const response = await request.post(`/api/projects/${project.id}/generate`, {
      data: { step, idempotencyKey: `${step}-${Date.now()}-${Math.random()}` },
    });
    expect(response.status(), `${step}: ${await response.text()}`).toBe(200);
  }

  const bundle = (await (await request.get(`/api/projects/${project.id}`)).json()) as {
    project: { title: string };
    photos: {
      id: string;
      roleSource: string;
      aiCutKind?: string | null;
      warnings?: { code: string; message: string }[];
    }[];
    blocks: { type: string; data: Record<string, unknown> }[];
    review: { blockingCount: number };
  };

  // 사진 1장 + AI 컷 4장
  expect(bundle.photos.length).toBe(5);
  expect(bundle.photos.filter((photo) => photo.roleSource === "ai").length).toBe(4);
  expect(bundle.photos.map((photo) => photo.aiCutKind).filter(Boolean).sort()).toEqual(["detail", "extra", "hero", "usage"]);

  // 네 컷은 서로 다른 그림이어야 한다(지문이 겹치면 중복 컷으로 표시된다)
  const cutPhotos = bundle.photos.filter((photo) => photo.roleSource === "ai");
  expect(cutPhotos.every((photo) => !(photo.warnings ?? []).some((warning) => warning.code === "duplicate_cut"))).toBe(true);

  // 사진만 올렸는데 상품명이 파일명이 아니라 AI가 읽은 이름으로 바뀐다
  expect(bundle.project.title).toBe(MOCK_ANALYSIS.productNameKo);

  // 모든 섹션이 만들어진다
  expect(bundle.blocks.map((block) => block.type)).toEqual(
    expect.arrayContaining(["hero", "hook", "points", "gallery", "spec", "usage", "components", "faq"]),
  );
  const hero = bundle.blocks.find((block) => block.type === "hero");
  const aiPhotoIds = bundle.photos.filter((photo) => photo.roleSource === "ai").map((photo) => photo.id);
  expect(aiPhotoIds).toContain(hero?.data.imagePhotoId as string);

  const hook = bundle.blocks.find((block) => block.type === "hook");
  expect(String(hook?.data.detailBody).length).toBeGreaterThan(40);

  const points = bundle.blocks.find((block) => block.type === "points") as unknown as { data: { items: { photoId?: string }[] } };
  expect(points.data.items.length).toBe(3);
  // 특장점에는 올린 원본 사진을 쓰고, AI 컷은 갤러리에 남긴다(같은 사진을 두 블록에 쓰지 않는다).
  const gallery = bundle.blocks.find((block) => block.type === "gallery") as unknown as {
    data: { items: { photoId: string | null }[] };
  };
  const galleryIds = gallery.data.items.map((item) => item.photoId);
  expect(galleryIds).not.toContain(hero?.data.imagePhotoId as string);
  expect(galleryIds.filter((id) => id && aiPhotoIds.includes(id)).length).toBe(3);
  const allIds = [hero?.data.imagePhotoId, ...points.data.items.map((item) => item.photoId), ...galleryIds].filter(Boolean);
  expect(new Set(allIds).size).toBe(allIds.length);

  // 미리보기 HTML 에 AI 카피와 세로형 레이아웃이 들어간다
  const preview = await request.get(`/api/projects/${project.id}/preview`);
  const html = await preview.text();
  expect(html).toContain("ndp-page");
  expect(html).toContain(MOCK_ANALYSIS.productNameKo.length > 0 ? "가방" : "");
  expect(html).toContain("AI ");
  expect(html).toContain("연출컷");
  expect(html).not.toContain("ndp-footer");

  // 검수를 막는 필수 사실(SKU·상품명·카테고리)은 자동으로 채워 둔다
  expect(bundle.review.blockingCount).toBe(0);
});

test("AI 화면에서 사진 1장만 올리면 자동 생성이 끝까지 진행된다", async ({ page }) => {
  await page.goto("/new");
  await page.setInputFiles("[data-testid=photo-input]", PHOTO);
  // 상품명·설명·가격을 하나도 입력하지 않는다
  await page.getByTestId("submit-project").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{20,}\?auto=1/, { timeout: 60_000 });

  await expect(page.getByTestId("generate-panel")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("generate-progress")).toHaveText("6/6 완료", { timeout: 240_000 });
  await expect(page.getByTestId("generate-step-detail")).toContainText("완료");

  const frame = page.frameLocator("[data-testid=preview-frame]");
  await expect(frame.getByText("AI 착용·사용컷").first()).toBeVisible({ timeout: 30_000 });
  // 푸터를 없앴으므로 상품명은 문서 제목에서 확인한다.
  const frameHandle = await page.getByTestId("preview-frame").elementHandle();
  const previewFrame = await frameHandle?.contentFrame();
  expect(await previewFrame?.title()).toContain(MOCK_ANALYSIS.productNameKo);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
