import type { Photo } from "./types";
import { isNearDuplicate } from "@/lib/photos/similarity";

/**
 * 상세페이지 안에서 사진을 어디에 놓을지 정한다.
 *
 * 왜 필요한가: 히어로에 쓴 AI 컷을 갤러리에서 또 쓰고, 비슷하게 찍은 원본 두 장을
 * 연달아 넣으면 사용자 눈에는 "똑같은 사진이 여러 장"으로 보인다. 그래서
 *  - 한 사진은 한 번만 쓴다(히어로·특장점·갤러리 사이에서도 겹치지 않는다)
 *  - 지문(퍼셉추얼 해시)이 가까운 사진은 같은 사진으로 보고 하나만 남긴다
 *  - 남는 사진이 없으면 개수를 줄인다(억지로 채우지 않는다)
 */

export const AI_CUT_ORDER = ["hero", "usage", "detail", "extra"] as const;
export type AiCutKind = (typeof AI_CUT_ORDER)[number];

export function isAiCutKind(value: unknown): value is AiCutKind {
  return typeof value === "string" && (AI_CUT_ORDER as readonly string[]).includes(value);
}

/** 페이지에 쓸 수 있는 AI 컷인지 (중복 판정으로 표시된 컷은 뺀다) */
export function isUsableCut(photo: Photo): boolean {
  if (photo.roleSource !== "ai") return false;
  if (!isAiCutKind(photo.aiCutKind)) return false;
  return !photo.warnings.some((warning) => warning.code === "duplicate_cut");
}

export interface PhotoLayout {
  /** 히어로(대표) 사진 */
  heroPhotoId: string | null;
  /** 특장점 항목별 사진 — 중복 없음, 모자라면 null(글만 있는 행) */
  pointPhotoIds: (string | null)[];
  /** 갤러리 사진 — 중복 없음 */
  galleryPhotoIds: string[];
}

interface LayoutInput {
  id: string;
  role: Photo["role"];
  roleSource: Photo["roleSource"];
  aiCutKind?: string | null;
  phash?: string | null;
  orderIndex: number;
  warnings?: Photo["warnings"];
}

function hasHash(photo: LayoutInput): boolean {
  return Boolean(photo.phash);
}

/** 이미 고른 사진과 같거나(지문이 가까움) 같은 id 이면 true */
function clashes(photo: LayoutInput, chosen: LayoutInput[]): boolean {
  return chosen.some((other) => {
    if (other.id === photo.id) return true;
    if (hasHash(photo) && hasHash(other)) return isNearDuplicate(photo.phash, other.phash);
    return false;
  });
}

export function buildPhotoLayout(photos: LayoutInput[], pointsCount = 4): PhotoLayout {
  const banner = photos.filter((photo) => photo.role === "banner");
  const usable = photos.filter((photo) => photo.role !== "banner");
  const cuts = usable.filter(
    (photo) =>
      photo.roleSource === "ai" &&
      isAiCutKind(photo.aiCutKind) &&
      !(photo.warnings ?? []).some((warning) => warning.code === "duplicate_cut"),
  );
  const cutOf = (kind: AiCutKind) => cuts.find((photo) => photo.aiCutKind === kind) ?? null;
  const originals = usable
    .filter((photo) => photo.roleSource !== "ai")
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const heroPhoto = cutOf("hero") ?? originals[0] ?? null;
  const used: LayoutInput[] = heroPhoto ? [heroPhoto] : [];

  // 특장점: 올린 원본 사진을 서로 다른 각도로 쓴다.
  // AI 컷은 갤러리(사용 장면)에 남겨 두어야 같은 컷이 두 블록에 나오지 않는다.
  const pointPhotoIds: (string | null)[] = [];
  const pointPool: LayoutInput[] = [];
  for (const photo of originals) {
    if (pointPool.length >= pointsCount) break;
    if (clashes(photo, [...used, ...pointPool])) continue;
    pointPool.push(photo);
  }
  for (let index = 0; index < pointsCount; index++) {
    pointPhotoIds.push(pointPool[index]?.id ?? null);
  }
  used.push(...pointPool);

  // 갤러리: 나머지 컷 → 남는 원본 순서. 히어로·특장점에 쓴 사진은 넣지 않는다.
  const gallery: LayoutInput[] = [];
  for (const photo of [cutOf("usage"), cutOf("extra"), cutOf("detail")]) {
    if (!photo) continue;
    if (clashes(photo, [...used, ...gallery])) continue;
    gallery.push(photo);
  }
  for (const photo of originals) {
    if (gallery.length >= 6) break;
    if (clashes(photo, [...used, ...gallery])) continue;
    gallery.push(photo);
  }
  used.push(...gallery);

  return {
    heroPhotoId: heroPhoto?.id ?? null,
    pointPhotoIds,
    galleryPhotoIds: gallery.slice(0, 6).map((photo) => photo.id),
  };
}

/** 배치에 쓰이지 않은 사진(배너 제외) — 편집 화면 안내용 */
export function unusedPhotoIds(photos: LayoutInput[], layout: PhotoLayout): string[] {
  const used = new Set<string>([
    ...(layout.heroPhotoId ? [layout.heroPhotoId] : []),
    ...layout.pointPhotoIds.filter((id): id is string => Boolean(id)),
    ...layout.galleryPhotoIds,
  ]);
  return photos.filter((photo) => photo.role !== "banner" && !used.has(photo.id)).map((photo) => photo.id);
}
