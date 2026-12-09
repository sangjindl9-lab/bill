import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createBlock } from "@/lib/domain/blocks";
import { getTemplate } from "@/lib/domain/templates";
import type { AnyBlock } from "@/lib/domain/types";
import {
  arrangeBlocks,
  attachBanner,
  autoAttachBanners,
  keepBannerBlocks,
  removeBanner,
  saveBanner,
} from "@/lib/services/bannerService";
import { createProject, loadBundle } from "@/lib/services/projectService";
import { renderDetailPageHtml } from "@/lib/render/html";
import { storageKeys, type FileStorage } from "@/lib/storage";
import { sampleImage, testContext } from "./helpers";

async function projectFor(ownerKey: string, repos: ReturnType<typeof testContext>["repos"], storage: FileStorage) {
  const file = sampleImage("tumbler-front.png");
  return createProject(repos, storage, {
    ownerKey,
    title: "텀블러",
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [{ name: file.name, buffer: file.buffer }],
  });
}

function bannerBlock(projectId: string, position: "top" | "bottom", orderIndex: number, name = "이벤트"): AnyBlock {
  const block = createBlock("banner", getTemplate("living"), orderIndex);
  return {
    ...block,
    id: randomUUID(),
    projectId,
    data: { imagePhotoId: "photo-1", name, linkUrl: "", position, bannerId: "" },
  } as AnyBlock;
}

describe("고정 배너 보관함", () => {
  it("배너를 저장하면 파일과 목록 항목이 만들어진다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const sample = sampleImage("tumbler-front.png");
    const banner = await saveBanner(repos, storage, {
      ownerKey,
      name: "여름 세일",
      position: "top",
      autoAttach: true,
      buffer: sample.buffer,
      mime: "image/png",
    });

    expect(banner.name).toBe("여름 세일");
    expect(banner.position).toBe("top");
    expect(banner.autoAttach).toBe(true);
    expect(banner.width).toBeGreaterThan(100);
    expect(storage.exists(storageKeys.banner(ownerKey, banner.id, "jpg"))).toBe(true);
    expect(repos.banners.listByOwner(ownerKey)).toHaveLength(1);
  });

  it("다른 사용자의 배너는 목록에 섞이지 않고, 삭제하면 파일도 지운다", async () => {
    const { repos, storage } = testContext();
    const ownerA = `banner-owner-${randomUUID()}`;
    const ownerB = `banner-owner-${randomUUID()}`;
    const sample = sampleImage("tumbler-front.png");
    const banner = await saveBanner(repos, storage, {
      ownerKey: ownerA,
      name: "A 배너",
      position: "bottom",
      autoAttach: true,
      buffer: sample.buffer,
      mime: "image/png",
    });

    expect(repos.banners.listByOwner(ownerB)).toHaveLength(0);
    await removeBanner(repos, storage, ownerA, banner.id);
    expect(repos.banners.listByOwner(ownerA)).toHaveLength(0);
    expect(storage.exists(storageKeys.banner(ownerA, banner.id, "jpg"))).toBe(false);
  });
});

describe("고정 배너 첨부", () => {
  it("상단 배너는 본문 블록보다 앞, 하단 배너는 뒤에 놓인다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const project = await projectFor(ownerKey, repos, storage);
    const hero = createBlock("hero", getTemplate("living"), 0);
    repos.blocks.insert({ ...hero, id: randomUUID(), projectId: project.id } as AnyBlock);

    const sample = sampleImage("tumbler-front.png");
    const top = await saveBanner(repos, storage, {
      ownerKey,
      name: "상단 이벤트",
      position: "top",
      autoAttach: false,
      buffer: sample.buffer,
      mime: "image/png",
    });
    const bottom = await saveBanner(repos, storage, {
      ownerKey,
      name: "하단 공지",
      position: "bottom",
      autoAttach: false,
      buffer: sample.buffer,
      mime: "image/png",
    });

    await attachBanner(repos, storage, project, bottom);
    await attachBanner(repos, storage, project, top);

    const blocks = repos.blocks.list(project.id);
    expect(blocks.map((block) => block.type)).toEqual(["banner", "hero", "banner"]);
    expect((blocks[0].data as { position?: string }).position).toBe("top");
    expect((blocks[2].data as { position?: string }).position).toBe("bottom");

    const photos = repos.photos.list(project.id);
    const bannerPhoto = photos.find((photo) => photo.role === "banner");
    expect(bannerPhoto).toBeTruthy();
    expect(photos.filter((photo) => photo.role === "banner")).toHaveLength(2);
  });

  it("같은 배너를 두 번 붙여도 블록이 늘지 않는다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const project = await projectFor(ownerKey, repos, storage);
    const sample = sampleImage("tumbler-front.png");
    const banner = await saveBanner(repos, storage, {
      ownerKey,
      name: "이벤트",
      position: "bottom",
      autoAttach: false,
      buffer: sample.buffer,
      mime: "image/png",
    });

    const first = await attachBanner(repos, storage, project, banner);
    const second = await attachBanner(repos, storage, project, banner, "top");
    expect(second.block.id).toBe(first.block.id);
    expect(repos.blocks.list(project.id).filter((block) => block.type === "banner")).toHaveLength(1);
  });

  it("자동 첨부 ON 배너만 새 프로젝트에 붙는다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const sample = sampleImage("tumbler-front.png");
    const on = await saveBanner(repos, storage, {
      ownerKey,
      name: "자동",
      position: "top",
      autoAttach: true,
      buffer: sample.buffer,
      mime: "image/png",
    });
    await saveBanner(repos, storage, {
      ownerKey,
      name: "수동",
      position: "bottom",
      autoAttach: false,
      buffer: sample.buffer,
      mime: "image/png",
    });

    const project = await projectFor(ownerKey, repos, storage);
    const blocks = repos.blocks.list(project.id);
    const banners = blocks.filter((block) => block.type === "banner");
    expect(banners).toHaveLength(1);
    expect((banners[0].data as { bannerId?: string }).bannerId).toBe(on.id);
    expect(blocks[0].type).toBe("banner");

    const bundle = loadBundle(repos, project);
    expect(bundle.photos.some((photo) => photo.role === "banner")).toBe(true);
  });

  it("AI 초안으로 블록을 다시 만들어도 붙여 둔 배너는 유지된다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const project = await projectFor(ownerKey, repos, storage);
    const sample = sampleImage("tumbler-front.png");
    const banner = await saveBanner(repos, storage, {
      ownerKey,
      name: "하단 안내",
      position: "bottom",
      autoAttach: false,
      buffer: sample.buffer,
      mime: "image/png",
    });
    await attachBanner(repos, storage, project, banner);

    const generated = ["hero", "hook", "points"].map((type, index) => {
      const block = createBlock(type as "hero" | "hook" | "points", getTemplate("living"), index);
      return { ...block, id: randomUUID(), projectId: project.id } as AnyBlock;
    });
    const merged = keepBannerBlocks(repos, project, generated);
    repos.blocks.replaceAll(project.id, merged);

    const blocks = repos.blocks.list(project.id);
    expect(blocks.map((block) => block.type)).toEqual(["hero", "hook", "points", "banner"]);
    expect(repos.photos.list(project.id).filter((photo) => photo.role === "banner")).toHaveLength(1);
  });

  it("arrangeBlocks 는 상단 → 본문 → 하단 순으로 orderIndex 를 다시 매긴다", () => {
    const ordered = arrangeBlocks([
      bannerBlock("p", "bottom", 0, "하단"),
      { ...bannerBlock("p", "top", 1, "상단") },
      { ...createBlock("hero", getTemplate("living"), 2), id: randomUUID(), projectId: "p" } as AnyBlock,
    ]);
    expect(ordered.map((block) => (block.type === "banner" ? (block.data as { name: string }).name : block.type))).toEqual([
      "상단",
      "hero",
      "하단",
    ]);
    expect(ordered.map((block) => block.orderIndex)).toEqual([0, 1, 2]);
  });

  it("미리보기 HTML 에 배너 이미지가 페이지 폭으로 들어간다", async () => {
    const { repos, storage } = testContext();
    const ownerKey = `banner-owner-${randomUUID()}`;
    const sample = sampleImage("tumbler-front.png");
    const banner = await saveBanner(repos, storage, {
      ownerKey,
      name: "배송 안내",
      position: "top",
      autoAttach: true,
      buffer: sample.buffer,
      mime: "image/png",
    });
    const project = await projectFor(ownerKey, repos, storage);
    const bundle = loadBundle(repos, project);
    const html = renderDetailPageHtml({
      productTitle: project.title,
      template: getTemplate("living"),
      channel: { width: 860, maxHeight: null },
      blocks: bundle.blocks,
      photos: bundle.photos,
      facts: [],
      brandKit: null,
      imageSrc: () => "data:image/jpeg;base64,AAAA",
      watermark: false,
    });
    expect(html).toContain("ndp-banner");
    expect(html).toContain("배송 안내");
    const bannerIndex = html.indexOf('<section class="ndp-block ndp-banner');
    const heroIndex = html.indexOf('<section class="ndp-block ndp-hero');
    expect(bannerIndex).toBeGreaterThan(-1);
    if (heroIndex > -1) expect(bannerIndex).toBeLessThan(heroIndex);
    expect(banner.id).toBeTruthy();
  });
});
