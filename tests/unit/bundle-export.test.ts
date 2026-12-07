import JSZip from "jszip";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { KEYWORD_NOTICE, buildContentBundle, keywordCandidates, noticeRows } from "@/lib/export/bundle";
import { createBlock } from "@/lib/domain/blocks";
import { getTemplate } from "@/lib/domain/templates";
import { loadBundle } from "@/lib/services/projectService";
import { getStorage, storageKeys } from "@/lib/storage";
import { approveFact, makeProject } from "./helpers";

async function buildBundleFixture() {
  const { project, repos } = await makeProject({ photos: 2, title: "이음 스테인리스 텀블러 500mL" });
  approveFact(repos, project, "sku", "SKU", "EUM-T500");
  approveFact(repos, project, "name", "상품명", "이음 스테인리스 텀블러 500mL");
  approveFact(repos, project, "category", "카테고리", "생활용품 > 텀블러");
  approveFact(repos, project, "material", "소재", "스테인리스");
  approveFact(repos, project, "spec", "용량", "500mL");

  const template = getTemplate(project.templateId);
  const photos = repos.photos.list(project.id);
  const hero = createBlock("hero", template, 0);
  hero.id = `${project.id}-hero`;
  hero.projectId = project.id;
  hero.data = { heading: "이음 텀블러", subheading: "500mL", imagePhotoId: photos[0].id, badge: "" };
  const points = createBlock("points", template, 1);
  points.id = `${project.id}-points`;
  points.projectId = project.id;
  points.data = { title: "이런 점이 좋아요", items: [{ title: "소재", body: "스테인리스" }] };
  const faq = createBlock("faq", template, 2);
  faq.id = `${project.id}-faq`;
  faq.projectId = project.id;
  faq.data = { title: "배송·교환 안내", items: [], shipping: "결제 후 2일 내 발송", exchange: "수령 후 7일 내 교환" };
  repos.blocks.replaceAll(project.id, [hero, points, faq]);

  const bundle = loadBundle(repos, project);
  const storage = getStorage();
  const photoBuffers = new Map<string, { buffer: Buffer; mime: string }>();
  for (const photo of photos) {
    const ext = photo.mime === "image/png" ? "png" : "jpg";
    photoBuffers.set(photo.id, { buffer: await storage.get(storageKeys.original(project.id, photo.id, ext)), mime: photo.mime });
  }
  const detailJpeg = await sharp({
    create: { width: 848, height: 2000, channels: 3, background: "#ffffff" },
  })
    .jpeg()
    .toBuffer();
  return { project, repos, bundle, photoBuffers, detailJpeg };
}

describe("2차 — 상품 콘텐츠 묶음 ZIP", () => {
  it("묶음에는 썸네일·옵션·상세·문구·키워드 후보·상품정보고시가 들어 있다", async () => {
    const { bundle, photoBuffers, detailJpeg } = await buildBundleFixture();
    const result = await buildContentBundle({
      bundle,
      blocks: bundle.blocks,
      facts: bundle.facts,
      title: bundle.project.title,
      photos: bundle.photos,
      photoBuffers,
      detailJpeg,
      locale: "ko",
      versionLabel: "v001",
    });

    const zip = await JSZip.loadAsync(result.buffer);
    const names = Object.keys(zip.files);
    expect(names).toContain("thumbnail_1x1.jpg");
    expect(names.some((name) => name.startsWith("option_01_"))).toBe(true);
    expect(names).toContain("detail_full.jpg");
    expect(names).toContain("product_name.txt");
    expect(names).toContain("purchase_points.txt");
    expect(names).toContain("keywords.txt");
    expect(names).toContain("product_info_notice.html");
    expect(names).toContain("bundle_manifest.json");

    const keywords = await zip.file("keywords.txt")!.async("string");
    expect(keywords).toContain(KEYWORD_NOTICE);
    expect(keywords).toContain("달라집니다");

    const notice = await zip.file("product_info_notice.html")!.async("string");
    expect(notice).toContain("상품정보제공고시");
    expect(notice).toContain("이음 스테인리스 텀블러");

    const meta = await sharp(await zip.file("thumbnail_1x1.jpg")!.async("nodebuffer")).metadata();
    expect(meta.width).toBe(1000);
    expect(meta.height).toBe(1000);

    const manifest = JSON.parse(await zip.file("bundle_manifest.json")!.async("string"));
    expect(manifest.keywords.notice).toBe(KEYWORD_NOTICE);
    expect(manifest.disclaimer.join(" ")).toContain("보장하지 않습니다");
  }, 60_000);

  it("키워드 후보는 제목·승인 사실에서 만들고 보장 문구를 붙인다", async () => {
    const { bundle } = await buildBundleFixture();
    const keywords = keywordCandidates(bundle.project.title, bundle.facts, bundle.blocks);
    expect(keywords.length).toBeGreaterThan(0);
    expect(keywords.join(" ")).toContain("텀블러");
    expect(KEYWORD_NOTICE).toContain("보장 아님");
  });

  it("상품정보고시는 승인된 사실만 쓰고 빈 항목은 확인 필요로 둔다", async () => {
    const { bundle } = await buildBundleFixture();
    const rows = noticeRows(bundle.facts, bundle.blocks);
    expect(rows.find((row) => row.label.includes("품명"))?.value).toContain("이음 스테인리스 텀블러");
    expect(rows.find((row) => row.label === "제조국")?.value).toBe("확인 필요");
    expect(rows.find((row) => row.label === "배송 안내")?.value).toBe("결제 후 2일 내 발송");
  });
});
