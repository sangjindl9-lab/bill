import { describe, expect, test } from "vitest";
import { buildPhotoLayout, isUsableCut } from "@/lib/domain/photoLayout";
import type { Photo } from "@/lib/domain/types";

/**
 * 사진 배치 규칙 — "같은 사진이 두 번 나오지 않는다".
 * 사용자가 실제로 겪은 문제: 히어로에 쓴 AI 컷이 갤러리에 또 나오고,
 * 비슷하게 찍은 원본 두 장이 연달아 붙어 "똑같은 사진 3장"으로 보였다.
 */

const BITS = {
  a: "1010101010101010101010101010101010101010101010101010101010101010",
  b: "0101010101010101010101010101010101010101010101010101010101010101",
  c: "1111000011110000111100001111000011110000111100001111000011110000",
  d: "0000111100001111000011110000111100001111000011110000111100001111",
};

/** DB에 저장되는 형식(average:difference:averageMirror:differenceMirror) */
function phash(bits: string): string {
  return [bits, bits, bits, bits].join(":");
}
const HASH_A = phash(BITS.a);
const HASH_B = phash(BITS.b);
const HASH_C = phash(BITS.c);
const HASH_D = phash(BITS.d);
const HASH_ORIGINAL = phash("1111111100000000111111110000000011111111000000001111111100000000");

function photo(partial: Partial<Photo> & { id: string }): Photo {
  return {
    projectId: "p1",
    originalName: `${partial.id}.jpg`,
    mime: "image/jpeg",
    width: 1200,
    height: 1200,
    bytes: 1000,
    role: "hero",
    roleSource: "suggested",
    warnings: [],
    orderIndex: 0,
    createdAt: "2026-12-09T00:00:00.000Z",
    provider: null,
    sourcePhotoId: null,
    aiCutKind: null,
    phash: null,
    ...partial,
  };
}

describe("buildPhotoLayout", () => {
  test("히어로 컷을 갤러리에서 다시 쓰지 않는다", () => {
    const photos = [
      photo({ id: "hero-cut", roleSource: "ai", aiCutKind: "hero", phash: HASH_A, orderIndex: 3 }),
      photo({ id: "usage-cut", roleSource: "ai", aiCutKind: "usage", phash: HASH_B, orderIndex: 4 }),
      photo({ id: "detail-cut", roleSource: "ai", aiCutKind: "detail", phash: HASH_C, orderIndex: 5 }),
      photo({ id: "extra-cut", roleSource: "ai", aiCutKind: "extra", phash: HASH_D, orderIndex: 6 }),
      photo({ id: "original-1", phash: HASH_ORIGINAL, orderIndex: 0 }),
    ];
    const layout = buildPhotoLayout(photos, 3);

    expect(layout.heroPhotoId).toBe("hero-cut");
    expect(layout.galleryPhotoIds).not.toContain("hero-cut");
    expect(layout.galleryPhotoIds).toEqual(["usage-cut", "extra-cut", "detail-cut"]);

    const pointIds = layout.pointPhotoIds.filter(Boolean) as string[];
    expect(pointIds).not.toContain("hero-cut");
    for (const id of pointIds) expect(layout.galleryPhotoIds).not.toContain(id);
  });

  test("같은 사진(거의 같은 지문)은 한 번만 쓴다", () => {
    const photos = [
      photo({ id: "hero-cut", roleSource: "ai", aiCutKind: "hero", phash: HASH_A }),
      photo({ id: "original-1", phash: HASH_B, orderIndex: 0 }),
      photo({ id: "original-1-copy", phash: HASH_B, orderIndex: 1 }),
      photo({ id: "original-2", phash: HASH_C, orderIndex: 2 }),
    ];
    const layout = buildPhotoLayout(photos, 3);
    const all = [layout.heroPhotoId, ...layout.pointPhotoIds, ...layout.galleryPhotoIds].filter(Boolean);
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain("original-1-copy");
  });

  test("중복으로 판정된 AI 컷은 배치에서 뺀다", () => {
    const duplicateCut = photo({
      id: "dup-cut",
      roleSource: "ai",
      aiCutKind: "detail",
      phash: HASH_A,
      warnings: [{ code: "duplicate_cut", message: "원본과 거의 같습니다." }],
    });
    expect(isUsableCut(duplicateCut)).toBe(false);

    const layout = buildPhotoLayout([photo({ id: "original-1", phash: HASH_B }), duplicateCut], 2);
    expect(layout.heroPhotoId).toBe("original-1");
    expect(layout.galleryPhotoIds).not.toContain("dup-cut");
  });

  test("사진이 모자라면 억지로 채우지 않는다", () => {
    const layout = buildPhotoLayout([photo({ id: "only", phash: HASH_A })], 3);
    expect(layout.heroPhotoId).toBe("only");
    expect(layout.pointPhotoIds).toEqual([null, null, null]);
    expect(layout.galleryPhotoIds).toEqual([]);
  });

  test("원본이 여러 장이면 컷마다 다른 원본을 참조할 수 있게 남겨 둔다", () => {
    const photos = [
      photo({ id: "original-1", phash: HASH_A, orderIndex: 0 }),
      photo({ id: "original-2", phash: HASH_B, orderIndex: 1 }),
      photo({ id: "usage-cut", roleSource: "ai", aiCutKind: "usage", phash: HASH_C, orderIndex: 2 }),
    ];
    const layout = buildPhotoLayout(photos, 3);
    expect(layout.heroPhotoId).toBe("original-1");
    expect(layout.pointPhotoIds).toContain("original-2");
    expect(layout.galleryPhotoIds).toContain("usage-cut");
    expect(layout.galleryPhotoIds).not.toContain("original-1");
    // 특장점에는 AI 컷을 넣지 않는다(갤러리에 쓰기 위해 남겨 둔다).
    expect(layout.pointPhotoIds.filter(Boolean)).not.toContain("usage-cut");
  });
});
