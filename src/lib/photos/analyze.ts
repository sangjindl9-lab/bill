import sharp from "sharp";
import type { PhotoRole, PhotoWarning } from "@/lib/domain/types";

export interface ImageAnalysis {
  format: "jpeg" | "png" | "webp";
  ext: "jpg" | "png" | "webp";
  mime: string;
  width: number;
  height: number;
  bytes: number;
  blurVariance: number;
  averageHash: string;
  palette: string[];
  visualDescription: string;
}

const ALLOWED: Record<string, { ext: "jpg" | "png" | "webp"; mime: string }> = {
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  webp: { ext: "webp", mime: "image/webp" },
};

export const MAX_PIXELS = 40_000_000;

/** 사진의 실제 형식·크기·픽셀 수를 검사한다. (확장자가 아니라 내용 기준) */
export async function analyzeImage(buffer: Buffer): Promise<ImageAnalysis> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(buffer, { failOn: "error" }).metadata();
  } catch {
    throw new Error("사진 파일을 읽지 못했습니다. JPG·PNG·WebP 사진만 올릴 수 있습니다.");
  }
  const format = meta.format ?? "";
  const allowed = ALLOWED[format];
  if (!allowed) {
    throw new Error("JPG·PNG·WebP 사진만 올릴 수 있습니다.");
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 50 || height < 50) throw new Error("사진 크기가 너무 작습니다.");
  if (width * height > MAX_PIXELS) throw new Error("사진 픽셀 수가 너무 큽니다. 4,000만 픽셀 이하로 올려 주세요.");

  const { data: grey, info } = await sharp(buffer)
    .resize({ width: 256, fit: "inside", withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const blurVariance = laplacianVariance(grey, info.width, info.height);
  const averageHash = await averageHashOf(buffer);
  const palette = await dominantColors(buffer);
  const visualDescription = describeVisuals(palette);

  return {
    format: format as ImageAnalysis["format"],
    ext: allowed.ext,
    mime: allowed.mime,
    width,
    height,
    bytes: buffer.byteLength,
    blurVariance,
    averageHash,
    palette,
    visualDescription,
  };
}

function laplacianVariance(data: Buffer, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const center = data[y * width + x];
      const value =
        -4 * center +
        data[(y - 1) * width + x] +
        data[(y + 1) * width + x] +
        data[y * width + x - 1] +
        data[y * width + x + 1];
      sum += value;
      sumSq += value * value;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

async function averageHashOf(buffer: Buffer): Promise<string> {
  const { data } = await sharp(buffer).resize(8, 8, { fit: "fill" }).greyscale().raw().toBuffer({
    resolveWithObject: true,
  });
  const values = Array.from(data);
  const mean = values.reduce((acc, value) => acc + value, 0) / values.length;
  return values.map((value) => (value >= mean ? "1" : "0")).join("");
}

export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return a.length;
  let distance = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) distance++;
  return distance;
}

async function dominantColors(buffer: Buffer): Promise<string[]> {
  const { data, info } = await sharp(buffer)
    .resize(32, 32, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = `${Math.round(r / 32)}-${Math.round(g / 32)}-${Math.round(b / 32)}`;
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((bucket) =>
      `#${[bucket.r, bucket.g, bucket.b]
        .map((value) => Math.round(value / bucket.count).toString(16).padStart(2, "0"))
        .join("")}`,
    );
}

/** 사진에서 보이는 "색"만 묘사한다. 재질·용량·인증 등은 여기서 만들지 않는다. */
export function describeVisuals(palette: string[]): string {
  if (palette.length === 0) return "색상 정보를 읽지 못했습니다.";
  const names = palette.map(colorName);
  const unique = [...new Set(names)].slice(0, 2);
  return `${unique.join("·")} 계열의 색이 보입니다.`;
}

function colorName(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2 / 255;
  const saturation = max === min ? 0 : (max - min) / (max + min > 255 ? 510 - max - min : max + min);
  if (saturation < 0.12) {
    if (lightness > 0.85) return "흰색";
    if (lightness > 0.55) return "밝은 회색";
    if (lightness > 0.25) return "회색";
    return "검정";
  }
  if (r >= g && r >= b) return g > r * 0.7 ? "주황" : "빨강";
  if (g >= r && g >= b) return "초록";
  if (b >= r && b >= g) return r > b * 0.7 ? "보라" : "파랑";
  return "혼합색";
}

export function suggestRole(index: number): PhotoRole {
  return index === 0 ? "hero" : "detail";
}

/** 사진 품질·유사도·라벨 판독 경고를 만든다. (없는 각도·색상을 만들어 넣지 않는다) */
export function photoWarnings(input: {
  width: number;
  height: number;
  blurVariance: number;
  role: PhotoRole;
  similarTo?: string;
}): PhotoWarning[] {
  const warnings: PhotoWarning[] = [];
  if (input.width < 800 || input.height < 800) {
    warnings.push({
      code: "low_resolution",
      message: `해상도가 ${input.width}×${input.height}px 로 낮습니다. 800px 이상 사진을 권장합니다.`,
    });
  }
  if (input.blurVariance < 45) {
    warnings.push({
      code: "blurry",
      message: "사진이 흐릿해 보입니다. 초점이 맞은 사진을 다시 올려 주세요.",
    });
  }
  if (input.similarTo) {
    warnings.push({
      code: "similar",
      message: `올린 사진과 거의 같습니다(${input.similarTo}). 다른 각도의 사진을 추가로 촬영해 주세요.`,
    });
  }
  if (input.role === "label") {
    warnings.push({
      code: "label_unreadable",
      message: "라벨 글자는 자동으로 읽지 않습니다. 라벨의 수치·인증은 직접 확인해 사실 카드에 입력해 주세요.",
    });
  }
  return warnings;
}
