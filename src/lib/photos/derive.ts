import sharp from "sharp";
import { z } from "zod";

export const derivativeInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("crop"),
    params: z.object({
      xPct: z.number().min(0).max(90),
      yPct: z.number().min(0).max(90),
      wPct: z.number().min(10).max(100),
      hPct: z.number().min(10).max(100),
    }),
  }),
  z.object({
    kind: z.literal("zoom"),
    params: z.object({ factor: z.number().min(1).max(3) }),
  }),
  z.object({
    kind: z.literal("rotate"),
    params: z.object({ degrees: z.number().min(-45).max(45) }),
  }),
  z.object({
    kind: z.literal("brightness"),
    params: z.object({ factor: z.number().min(0.5).max(1.6) }),
  }),
  z.object({
    kind: z.literal("background"),
    params: z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
  }),
]);

export type DerivativeInput = z.infer<typeof derivativeInputSchema>;

export const MAX_ROTATION = 15;
export const BRIGHTNESS_RANGE: [number, number] = [0.8, 1.2];

export interface DerivativeResult {
  buffer: Buffer;
  width: number;
  height: number;
  params: Record<string, number | string>;
  notes: string[];
}

/**
 * 원본은 건드리지 않고 파생본만 만든다.
 * 과도한 보정(회전 ±15°, 밝기 0.8~1.2배 초과)은 자동 적용하지 않고 한계값으로 제한한 뒤 알린다.
 */
export async function renderDerivative(buffer: Buffer, input: DerivativeInput): Promise<DerivativeResult> {
  const meta = await sharp(buffer).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error("사진 크기를 읽을 수 없습니다.");

  const notes: string[] = [];
  let pipeline = sharp(buffer, { failOn: "error" }).rotate(); // EXIF 방향만 반영
  let params: Record<string, number | string> = { ...input.params };

  switch (input.kind) {
    case "crop": {
      const xPct = Math.min(input.params.xPct, 90);
      const yPct = Math.min(input.params.yPct, 90);
      const wPct = Math.min(input.params.wPct, 100 - xPct);
      const hPct = Math.min(input.params.hPct, 100 - yPct);
      const left = Math.round((xPct / 100) * width);
      const top = Math.round((yPct / 100) * height);
      const cropWidth = Math.max(10, Math.round((wPct / 100) * width));
      const cropHeight = Math.max(10, Math.round((hPct / 100) * height));
      pipeline = pipeline.extract({ left, top, width: cropWidth, height: cropHeight });
      params = { xPct, yPct, wPct, hPct };
      break;
    }
    case "zoom": {
      const factor = Math.min(Math.max(input.params.factor, 1), 3);
      const cropWidth = Math.round(width / factor);
      const cropHeight = Math.round(height / factor);
      const left = Math.round((width - cropWidth) / 2);
      const top = Math.round((height - cropHeight) / 2);
      pipeline = pipeline
        .extract({ left, top, width: cropWidth, height: cropHeight })
        .resize(width, height, { fit: "fill" });
      params = { factor };
      break;
    }
    case "rotate": {
      const requested = input.params.degrees;
      const degrees = Math.max(-MAX_ROTATION, Math.min(MAX_ROTATION, requested));
      if (Math.abs(requested) > MAX_ROTATION) {
        notes.push(`회전은 ±${MAX_ROTATION}°까지만 적용했습니다(요청 ${requested}°).`);
      }
      pipeline = pipeline.rotate(degrees, { background: { r: 255, g: 255, b: 255, alpha: 1 } });
      params = { degrees };
      break;
    }
    case "brightness": {
      const requested = input.params.factor;
      const factor = Math.max(BRIGHTNESS_RANGE[0], Math.min(BRIGHTNESS_RANGE[1], requested));
      if (Math.abs(requested - factor) > 0.001) {
        notes.push(
          `밝기는 ${BRIGHTNESS_RANGE[0]}~${BRIGHTNESS_RANGE[1]}배까지만 적용했습니다(요청 ${requested}배).`,
        );
      }
      pipeline = pipeline.modulate({ brightness: factor });
      params = { factor };
      break;
    }
    case "background": {
      const color = input.params.color;
      pipeline = pipeline
        .flatten({ background: color })
        .resize(width, height, { fit: "contain", background: color });
      params = { color };
      notes.push("배경을 단색으로 채운 파생본입니다. 원본과 비교한 뒤 사용하세요.");
      break;
    }
  }

  const output = await pipeline.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  return {
    buffer: output.data,
    width: output.info.width,
    height: output.info.height,
    params,
    notes,
  };
}
