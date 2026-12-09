/**
 * 무료 체험 회원의 AI 컷에 서버에서 워터마크를 합성한다.
 *
 * 미리보기 화면은 자유롭게 볼 수 있지만, `?download=1` 만 막는 것으로는
 * 이미지 주소를 새 탭에 열어 고해상도 원본을 저장할 수 있었다.
 * 그래서 무료 체험(플랜 free · 보너스 0)에게는 AI 생성 컷·연출 컷을 **워터마크가 찍힌 이미지로만** 내려 준다.
 * 유료 회원에게는 기존처럼 원본을 그대로 준다.
 */
import sharp from "sharp";

export const WATERMARK_TEXT = "누구나 상세 페이지 · 무료 체험";

/** 만든 워터마크 이미지는 내용이 변하지 않으므로 메모리에 잠깐 재사용한다. */
const cache = new Map<string, Buffer>();
const MAX_CACHE = 64;
const MAX_CACHE_BYTES = 48 * 1024 * 1024;
let cacheBytes = 0;

function remember(key: string, buffer: Buffer): void {
  if (cache.has(key)) return;
  cache.set(key, buffer);
  cacheBytes += buffer.byteLength;
  while (cache.size > MAX_CACHE || cacheBytes > MAX_CACHE_BYTES) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = cache.get(oldest);
    cache.delete(oldest);
    cacheBytes -= removed?.byteLength ?? 0;
  }
}

export function clearWatermarkCache(): void {
  cache.clear();
  cacheBytes = 0;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** 한 칸짜리 타일(대각선 글자) — composite 의 tile 옵션으로 이미지 전체에 반복된다. */
export function watermarkTileSvg(tileWidth: number, tileHeight: number, text = WATERMARK_TEXT): string {
  const fontSize = Math.max(13, Math.min(34, Math.round(tileWidth * 0.052)));
  const label = escapeXml(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${tileWidth}" height="${tileHeight}" viewBox="0 0 ${tileWidth} ${tileHeight}">
  <g transform="rotate(-30 ${tileWidth / 2} ${tileHeight / 2})" opacity="0.42">
    <text x="${tileWidth / 2}" y="${tileHeight / 2}" text-anchor="middle" dominant-baseline="middle"
      font-family="Noto Sans CJK KR, Noto Sans KR, Malgun Gothic, Apple SD Gothic Neo, sans-serif"
      font-size="${fontSize}" font-weight="700" fill="#ffffff" stroke="#111111" stroke-width="0.9"
      paint-order="stroke">${label}</text>
  </g>
</svg>`;
}

export interface WatermarkResult {
  buffer: Buffer;
  mime: string;
}

const EXT_OF_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function extensionOfMime(mime: string): string {
  return EXT_OF_MIME[mime] ?? "jpg";
}

/**
 * 이미지에 워터마크를 합성한다.
 * 원본 해상도는 유지하고, 형식(jpg/png/webp)은 들어온 그대로 되돌려 준다.
 */
export async function watermarkImage(
  buffer: Buffer,
  mime: string,
  options: { cacheKey?: string } = {},
): Promise<WatermarkResult> {
  const ext = extensionOfMime(mime);
  const outputMime = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
  const key = options.cacheKey ? `${options.cacheKey}:${ext}` : null;
  if (key) {
    const hit = cache.get(key);
    if (hit) return { buffer: hit, mime: outputMime };
  }

  const image = sharp(buffer, { animated: false });
  const meta = await image.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) return { buffer, mime };

  // 화면 크기에 상관없이 글자가 읽히도록 타일 크기를 원본 폭에 맞춘다.
  const tileWidth = Math.max(260, Math.min(560, Math.round(width / 2.6)));
  const tileHeight = Math.max(150, Math.round(tileWidth * 0.62));
  const tile = Buffer.from(watermarkTileSvg(tileWidth, tileHeight));

  let pipeline = sharp(buffer, { animated: false }).composite([{ input: tile, tile: true, blend: "over" }]);
  if (ext === "jpg") pipeline = pipeline.jpeg({ quality: 84, mozjpeg: true });
  else if (ext === "webp") pipeline = pipeline.webp({ quality: 86 });
  else if (ext === "gif") pipeline = pipeline.png();
  else pipeline = pipeline.png({ compressionLevel: 6 });

  const out = await pipeline.toBuffer();
  if (key) remember(key, out);
  return { buffer: out, mime: ext === "gif" ? "image/png" : outputMime };
}
