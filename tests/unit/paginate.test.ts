import { describe, expect, it } from "vitest";
import { chunkForStitch, planPages, type BlockHeight } from "@/lib/render/paginate";

const heights: BlockHeight[] = [
  { blockId: "a", type: "hero", height: 1200 },
  { blockId: "b", type: "points", height: 700 },
  { blockId: "c", type: "gallery", height: 900 },
  { blockId: "d", type: "spec", height: 1600 },
];

describe("planPages — 블록 경계 분할", () => {
  it("세로 상한 안에서 블록을 합치고, 어떤 블록도 쪼개지 않는다", () => {
    const pages = planPages(heights, 2000);
    expect(pages.map((page) => page.blockIds)).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(pages.every((page) => page.height <= 2000)).toBe(true);
    expect(pages.some((page) => page.oversized)).toBe(false);
  });

  it("표 블록이 상한보다 크면 자르지 않고 단독 페이지로 두고 알린다", () => {
    const pages = planPages(
      [
        { blockId: "intro", type: "points", height: 500 },
        { blockId: "long-table", type: "spec", height: 9000 },
        { blockId: "faq", type: "faq", height: 800 },
      ],
      5000,
    );
    expect(pages.map((page) => page.blockIds)).toEqual([["intro"], ["long-table"], ["faq"]]);
    expect(pages[1].oversized).toBe(true);
    // 어떤 페이지도 블록을 쪼개 담지 않는다
    const all = pages.flatMap((page) => page.blockIds);
    expect(all).toEqual(["intro", "long-table", "faq"]);
  });

  it("상한이 없으면 한 페이지에 모두 담는다", () => {
    const pages = planPages(heights, null);
    expect(pages).toHaveLength(1);
    expect(pages[0].blockIds).toHaveLength(4);
  });
});

describe("chunkForStitch — 긴 이미지 이어붙이기", () => {
  it("브라우저 캡처 한계에 맞춰 블록 단위로 묶는다", () => {
    const chunks = chunkForStitch(heights, 1500);
    expect(chunks.flat().map((item) => item.blockId)).toEqual(["a", "b", "c", "d"]);
    expect(chunks.map((chunk) => chunk.map((item) => item.blockId))).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });
});
