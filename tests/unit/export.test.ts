import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";
import { exportProject } from "@/lib/services/exportService";
import { approveFact, makeProject, testContext } from "./helpers";
import { HttpError } from "@/lib/security/errors";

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
});
