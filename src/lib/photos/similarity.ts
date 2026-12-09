import sharp from "sharp";

/**
 * 사진 중복 판정(퍼셉추얼 해시).
 *
 * 왜 필요한가: 같은 상품을 조금 다른 각도에서 찍은 사진, 또는 AI가 원본을 거의 그대로
 * 되돌려 준 컷이 상세페이지에 두 번 들어가면 사용자 눈에는 "똑같은 사진"으로 보인다.
 * 그래서 사진마다 지문(해시)을 만들어 두고, 두 사진의 지문이 가까우면 같은 사진으로 본다.
 *
 * - average hash(aHash): 8×8 그레이스케일 평균 대비 밝기 — 전체 밝기 분포·구도 비교
 * - difference hash(dHash): 8×8 인접 픽셀 밝기 변화 — 윤곽·패턴 비교
 * - 거울상(mirror) 해시: 원본을 좌우 반전한 사진(같은 사진을 뒤집어 쓴 경우)도 잡아낸다.
 */

export interface PerceptualHash {
  average: string;
  difference: string;
  averageMirror: string;
  differenceMirror: string;
}

export const PHASH_SIZE = 64;

/** 이 값 이하이면 "같은 사진"으로 본다(64비트 중 다른 비트 수). */
export const SIMILAR_THRESHOLD = 10;

async function grey(buffer: Buffer, width: number, height: number, mirror: boolean): Promise<number[]> {
  let pipeline = sharp(buffer, { failOn: "error" }).rotate();
  if (mirror) pipeline = pipeline.flop();
  const { data } = await pipeline
    .greyscale()
    .resize(width, height, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Array.from(data);
}

function averageBits(values: number[]): string {
  const mean = values.reduce((acc, value) => acc + value, 0) / values.length;
  return values.map((value) => (value >= mean ? "1" : "0")).join("");
}

function differenceBits(values: number[]): string {
  // 9×8 로 받아 가로 인접 픽셀을 비교한다.
  let bits = "";
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = values[y * 9 + x];
      const right = values[y * 9 + x + 1];
      bits += left >= right ? "1" : "0";
    }
  }
  return bits;
}

export async function perceptualHash(buffer: Buffer): Promise<PerceptualHash> {
  const [avg, avgMirror, diff, diffMirror] = await Promise.all([
    grey(buffer, 8, 8, false),
    grey(buffer, 8, 8, true),
    grey(buffer, 9, 8, false),
    grey(buffer, 9, 8, true),
  ]);
  return {
    average: averageBits(avg),
    difference: differenceBits(diff),
    averageMirror: averageBits(avgMirror),
    differenceMirror: differenceBits(diffMirror),
  };
}

/** DB(photos.phash)에 한 칸으로 저장하기 위한 인코딩 */
export function encodePhash(hash: PerceptualHash): string {
  return [hash.average, hash.difference, hash.averageMirror, hash.differenceMirror].join(":");
}

export function decodePhash(value: string | null | undefined): PerceptualHash | null {
  if (!value) return null;
  const parts = value.split(":");
  if (parts.length !== 4) return null;
  const [average, difference, averageMirror, differenceMirror] = parts;
  if (![average, difference, averageMirror, differenceMirror].every((part) => /^[01]{8,}$/.test(part))) return null;
  return { average, difference, averageMirror, differenceMirror };
}

export function hamming(a: string, b: string): number {
  if (!a || !b) return Number.MAX_SAFE_INTEGER;
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let distance = 0;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) distance++;
  return distance;
}

/**
 * 두 지문의 최소 거리.
 * 거울상(좌우 반전)까지 비교하므로 "같은 사진을 뒤집어 다시 쓴" 경우도 잡힌다.
 */
export function phashDistance(
  a: PerceptualHash | string | null | undefined,
  b: PerceptualHash | string | null | undefined,
): number {
  const left = typeof a === "string" || a == null ? decodePhash(typeof a === "string" ? a : null) : a;
  const right = typeof b === "string" || b == null ? decodePhash(typeof b === "string" ? b : null) : b;
  if (!left || !right) return Number.MAX_SAFE_INTEGER;
  return Math.min(
    hamming(left.average, right.average),
    hamming(left.difference, right.difference),
    hamming(left.average, right.averageMirror),
    hamming(left.difference, right.differenceMirror),
    hamming(left.averageMirror, right.average),
    hamming(left.differenceMirror, right.difference),
  );
}

export function isNearDuplicate(
  a: PerceptualHash | string | null | undefined,
  b: PerceptualHash | string | null | undefined,
  threshold = SIMILAR_THRESHOLD,
): boolean {
  return phashDistance(a, b) <= threshold;
}
