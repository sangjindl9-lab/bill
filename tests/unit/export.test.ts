import JSZip from "jszip";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";
import { exportProject } from "@/lib/services/exportService";
import { approveFact, makeProject, testContext } from "./helpers";
import { HttpError } from "@/lib/security/errors";
import { createThumbnail } from "@/lib/services/assetService";
import { storageKeys } from "@/lib/storage";

async function buildProject(options: { rows?: number } = {}) {
  const { project, repos } = await makeProject({ photos: 2, title: "긴 표 테스트 텀블러" });
  approveFact(repos, project, "sku", "SKU", "LONG-001");
  approveFact(repos, project, "name", "상품명", "긴 표 테스트 텀블러");
  approveFact(repos, project, "category", "카테고리", "생활용품 > 텀블러");
  approveFact(repos, project, "caution", "주의사항", "뜨거운 음료는 화상에 주의하세요.");

  const rows = options.rows ?? 24;
  for (let index = 1; index <= rows; index++) {
    approveFact(
      repos,
      project,
      "spec",
      `확인 항목 ${index}`,
      `아주 긴 한국어 설명 값 ${index} — 이 문장은 표 행 중간에서 잘리면 안 됩니다`,
    );
  }

  const blocks = generateDraft({
    project,
    template: getTemplate(project.templateId),
    photos: repos.photos.list(project.id),
    facts: repos.facts.list(project.id),
    factCandidates: [],
    brandKit: null,
    approvedName: "긴 표 테스트 텀블러",
  }).map((block, index) => ({ ...block, id: `${project.id}-lb${index}-${block.type}`, projectId: project.id }));
  repos.blocks.replaceAll(project.id, blocks);
  const storage = testContext().storage;
  return { project, repos, storage, blocks };
}

describe("출력 — 긴 표·분할·오프라인", () => {
  it("판매용 출력은 승인 전에는 막히고 초안 출력은 된다", async () => {
    const { project, repos, storage } = await buildProject({ rows: 3 });
    await expect(exportProject(repos, project, { kind: "jpg", draft: false })).rejects.toBeInstanceOf(HttpError);
    const draftOutput = await exportProject(repos, project, { kind: "jpg", draft: true }, storage);
    expect(draftOutput.kind).toBe("jpg");
    expect(draftOutput.bytes).toBeGreaterThan(1000);
    expect(draftOutput.filename).toMatch(/^LONG-001_ko_naver_smartstore_v\d{3}_01\.jpg$/);
  }, 120_000);

  it("분할 ZIP 은 블록 경계에서만 나누고 각 블록은 한 페이지에 온전히 들어간다", async () => {
    const { project, repos, storage, blocks } = await buildProject({ rows: 24 });
    const output = await exportProject(
      repos,
      project,
      { kind: "split_zip", draft: true, maxHeight: 1200 },
      storage,
    );
    const zip = await JSZip.loadAsync(await storage.get(output.path));
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string")) as {
      pages: { file: string; height: number; oversized: boolean; blocks: { id: string }[] }[];
      maxHeight: number;
    };

    expect(manifest.maxHeight).toBe(1200);
    expect(manifest.pages.length).toBeGreaterThan(1);

    const seen: string[] = [];
    for (const page of manifest.pages) {
      expect(await zip.file(page.file)).not.toBeNull();
      for (const block of page.blocks) seen.push(block.id);
      if (!page.oversized) expect(page.height).toBeLessThanOrEqual(1200);
    }
    expect(seen.sort()).toEqual(blocks.map((block) => block.id).sort());
    expect(new Set(seen).size).toBe(seen.length);

    // 표 블록은 1200px 보다 커서 단독 페이지(자르지 않음)로 표시된다
    const specId = blocks.find((block) => block.type === "spec")!.id;
    const specPage = manifest.pages.find((page) => page.blocks.some((block) => block.id === specId));
    expect(specPage?.oversized).toBe(true);
    expect(specPage?.blocks.map((block) => block.id)).toEqual([specId]);
  }, 180_000);

  it("HTML ZIP 은 외부 접속 없이 열리고 이미지가 함께 들어 있다", async () => {
    const { project, repos, storage } = await buildProject({ rows: 2 });
    const output = await exportProject(repos, project, { kind: "html_zip", draft: true }, storage);
    const zip = await JSZip.loadAsync(await storage.get(output.path));
    const html = await zip.file("index.html")!.async("string");

    expect(html).toContain("누구나 상세 페이지");
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain("<script>");
    const images = Object.keys(zip.files).filter((name) => name.startsWith("images/") && !name.endsWith("/"));
    expect(images.length).toBe(2);
    expect(html).toContain("images/photo-");
  }, 120_000);

  it("판매처 규격을 골라 쿠팡 780px·네이버 860px 폭으로 내보낸다", async () => {
    const { project, repos, storage } = await buildProject({ rows: 2 });
    const coupang = await exportProject(repos, project, { kind: "jpg", draft: true, channelPresetId: "coupang" }, storage);
    const coupangMeta = await sharp(await storage.get(coupang.path)).metadata();
    expect(coupangMeta.width).toBe(780);
    expect(coupang.filename).toContain("coupang");

    const naver = await exportProject(
      repos,
      project,
      { kind: "jpg", draft: true, channelPresetId: "naver_smartstore_860" },
      storage,
    );
    const naverMeta = await sharp(await storage.get(naver.path)).metadata();
    expect(naverMeta.width).toBe(860);
    expect(naver.filename).toContain("naver_smartstore_860");
  }, 180_000);

  it("판매처 규격과 별도로 1080px 세로 합본 1장을 만든다", async () => {
    const { project, repos, storage } = await buildProject({ rows: 2 });
    const jpg = await exportProject(repos, project, { kind: "combined", draft: true, channelPresetId: "coupang" }, storage);
    expect(jpg.kind).toBe("combined");
    expect(jpg.filename).toMatch(/^LONG-001_ko_combined1080_v\d{3}\.jpg$/);
    expect(jpg.channelPresetId).toBe("combined1080");
    const jpgMeta = await sharp(await storage.get(jpg.path)).metadata();
    expect(jpgMeta.width).toBe(1080);
    expect(jpgMeta.height).toBeGreaterThan(jpgMeta.width ?? 0);
    expect(jpgMeta.format).toBe("jpeg");

    const png = await exportProject(repos, project, { kind: "combined_png", draft: true }, storage);
    const pngMeta = await sharp(await storage.get(png.path)).metadata();
    expect(pngMeta.width).toBe(1080);
    expect(pngMeta.format).toBe("png");
    expect(png.filename.endsWith(".png")).toBe(true);
  }, 180_000);

  it("1000×1000 대표 썸네일을 만들 수 있다", async () => {
    const { project, repos, storage } = await buildProject({ rows: 2 });
    const photo = await createThumbnail(repos, storage, project, { badge: "BEST", headline: "매일 쓰는 텀블러" });
    expect(photo.width).toBe(1000);
    expect(photo.height).toBe(1000);
    const buffer = await storage.get(storageKeys.original(project.id, photo.id, "png"));
    const meta = await sharp(buffer).metadata();
    expect(meta.width).toBe(1000);
    expect(meta.height).toBe(1000);
    expect(meta.format).toBe("png");
  }, 180_000);
});
