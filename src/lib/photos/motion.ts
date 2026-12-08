import sharp from "sharp";
import { GIFEncoder, applyPalette, quantize } from "gifenc";

/**
 * 사진에서 움직이는 GIF(줌인·패닝 / 컷 전환)를 만든다.
 * - 이미 만든 AI 컷·원본 사진을 그대로 쓰므로 추가 AI 비용은 0원이다.
 * - 서버 CPU(sharp)만 쓴다.
 */

export interface MotionOptions {
  /** 출력 폭(px). 높이는 원본 비율을 따른다. */
  width?: number;
  /** 전체 프레임 수 (8~24) */
  frames?: number;
  /** 프레임 간격(ms) */
  delayMs?: number;
  /** zoom: 한 장을 천천히 확대·이동 / cuts: 여러 장을 번갈아 전환 */
  mode?: "zoom" | "cuts";
}

export interface MotionResult {
  buffer: Buffer;
  width: number;
  height: number;
  frames: number;
  byteLength: number;
}

const MIN_WIDTH = 240;
const MAX_WIDTH = 640;

export async function makeMotionGif(images: Buffer[], options: MotionOptions = {}): Promise<MotionResult> {
  if (images.length === 0) throw new Error("GIF로 만들 사진이 없습니다.");
  const mode = options.mode ?? (images.length > 1 ? "cuts" : "zoom");
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(options.width ?? 480)));
  const delayMs = Math.min(400, Math.max(40, Math.round(options.delayMs ?? 90)));
  const totalFrames = Math.min(24, Math.max(8, Math.round(options.frames ?? 16)));
  const perImage = Math.max(2, Math.ceil(totalFrames / images.length));

  const encoder = GIFEncoder();
  let palette: number[][] | null = null;
  let height = 0;
  let written = 0;

  for (let imageIndex = 0; imageIndex < images.length; imageIndex += 1) {
    const buffer = images[imageIndex];
    const meta = await sharp(buffer).rotate().metadata();
    const srcWidth = meta.width ?? 0;
    const srcHeight = meta.height ?? 0;
    if (srcWidth < 20 || srcHeight < 20) continue;

    // 첫 사진 비율로 전체 GIF 높이를 정한다.
    if (height === 0) height = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round((width * srcHeight) / srcWidth)));

    for (let frame = 0; frame < perImage; frame += 1) {
      const t = perImage === 1 ? 0 : frame / (perImage - 1);
      // 컷 전환은 앞뒤 사진의 줌 방향을 반대로 해 이어지는 느낌을 준다.
      const forward = mode === "cuts" ? imageIndex % 2 === 0 : true;
      const eased = forward ? t : 1 - t;
      const zoom = 1 + 0.12 * eased;
      const windowWidth = srcWidth / zoom;
      const windowHeight = Math.min(srcHeight, windowWidth * (height / width));
      const panX = (srcWidth - windowWidth) * (0.5 + (forward ? -1 : 1) * 0.12 * (eased - 0.5));
      const panY = (srcHeight - windowHeight) * 0.5;
      const left = Math.max(0, Math.min(srcWidth - windowWidth, panX));
      const top = Math.max(0, Math.min(srcHeight - windowHeight, panY));

      const raw = await sharp(buffer)
        .rotate()
        .extract({
          left: Math.round(left),
          top: Math.round(top),
          width: Math.max(2, Math.round(windowWidth)),
          height: Math.max(2, Math.round(windowHeight)),
        })
        .resize(width, height, { fit: "fill" })
        .removeAlpha()
        .raw()
        .toBuffer();

      if (!palette) palette = quantize(new Uint8Array(raw), 256, { format: "rgb565" });
      const indexed = applyPalette(new Uint8Array(raw), palette, "rgb565");
      encoder.writeFrame(indexed, width, height, { palette: written === 0 ? palette : undefined, delay: delayMs, repeat: 0 });
      written += 1;
      if (written >= totalFrames) break;
    }
    if (written >= totalFrames) break;
  }

  if (written === 0) throw new Error("GIF 프레임을 만들지 못했습니다.");
  encoder.finish();
  const bytes = Buffer.from(encoder.bytes());
  return { buffer: bytes, width, height, frames: written, byteLength: bytes.byteLength };
}
