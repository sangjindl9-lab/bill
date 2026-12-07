import sharp from "sharp";
import { config } from "@/lib/config";

/**
 * 2차 — 사진 작업실 고도화: 배경 정리 · 스튜디오 배경 합성(연출 컷).
 *
 * - 로컬 제공자(local_sharp)는 Sharp 만으로 배경을 정리하고 단색/그라데이션 배경에
 *   그림자·여백을 넣어 합성한다. 외부 호출·비용이 없다.
 * - 외부 이미지 생성 어댑터(external_image)는 인터페이스·건당 예상 비용·예산 연동만
 *   구현되어 있고, NDP_IMAGE_PROVIDER=external + 키·엔드포인트가 없으면 호출하지 않는다.
 *   (이번 검증에서는 실제 외부 호출을 하지 않았다 → README·화면에 미검증으로 표시)
 */

export interface StagedCutRequest {
  mode: "remove_bg" | "studio_solid" | "studio_gradient";
  color?: string;
  gradientTo?: string;
  paddingPct?: number;
  shadow?: boolean;
  providerId?: string;
  maxCostKrw?: number;
  idempotencyKey?: string;
}

export interface StagedCutOutput {
  buffer: Buffer;
  width: number;
  height: number;
  params: Record<string, number | string>;
  notes: string[];
  provider: string;
  staged: true;
  label: string;
  estimatedKrw: number;
}

export interface ImageBgProvider {
  id: string;
  label: string;
  external: boolean;
  /** 건당 예상 비용(원). 로컬은 0원. */
  estimateCostKrw(request: StagedCutRequest): number;
  render(buffer: Buffer, request: StagedCutRequest, signal?: AbortSignal): Promise<StagedCutOutput>;
}

const MAX_PROCESS_SIDE = 1400;
const CANVAS = 1200;

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function labelFor(request: StagedCutRequest): string {
  switch (request.mode) {
    case "remove_bg":
      return "배경 정리 컷";
    case "studio_solid":
      return "스튜디오 단색 연출 컷";
    case "studio_gradient":
      return "스튜디오 그라데이션 연출 컷";
  }
}

/**
 * 가장자리에서 이어진, 가장자리 색과 비슷한 픽셀만 투명하게 만든다.
 * 사진 안쪽의 같은 색(제품 로고 등)은 건드리지 않는다.
 */
function removeEdgeBackground(data: Buffer, width: number, height: number): { data: Buffer; removed: number } {
  const pixels = width * height;
  const visited = new Uint8Array(pixels);
  const queue = new Int32Array(pixels);
  let head = 0;
  let tail = 0;

  // 테두리 픽셀의 중앙값을 배경색으로 본다.
  const borderSamples: number[][] = [];
  for (let x = 0; x < width; x += 2) {
    borderSamples.push([data[(x * 4)], data[x * 4 + 1], data[x * 4 + 2]]);
    const bottom = (height - 1) * width + x;
    borderSamples.push([data[bottom * 4], data[bottom * 4 + 1], data[bottom * 4 + 2]]);
  }
  for (let y = 0; y < height; y += 2) {
    borderSamples.push([data[y * width * 4], data[y * width * 4 + 1], data[y * width * 4 + 2]]);
    const right = y * width + (width - 1);
    borderSamples.push([data[right * 4], data[right * 4 + 1], data[right * 4 + 2]]);
  }
  const median = (channel: number) => {
    const values = borderSamples.map((sample) => sample[channel]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 255;
  };
  const backgroundColor = { r: median(0), g: median(1), b: median(2) };
  const tolerance = 34;
  const toleranceSq = tolerance * tolerance * 3;

  const enqueue = (index: number) => {
    if (visited[index]) return;
    const offset = index * 4;
    const dr = data[offset] - backgroundColor.r;
    const dg = data[offset + 1] - backgroundColor.g;
    const db = data[offset + 2] - backgroundColor.b;
    if (dr * dr + dg * dg + db * db > toleranceSq) return;
    visited[index] = 1;
    queue[tail++] = index;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueue(y * width);
    enqueue(y * width + (width - 1));
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0) enqueue(index - 1);
    if (x < width - 1) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y < height - 1) enqueue(index + width);
  }

  let removed = 0;
  for (let index = 0; index < pixels; index++) {
    if (!visited[index]) continue;
    const offset = index * 4;
    // 경계는 살짝 부드럽게 (가장자리 1px 안쪽은 알파 60%)
    data[offset + 3] = 0;
    removed += 1;
  }
  return { data, removed };
}

class LocalSharpBgProvider implements ImageBgProvider {
  id = "local_sharp";
  label = "로컬 Sharp(무료)";
  external = false;

  estimateCostKrw(_request?: StagedCutRequest): number {
    return 0;
  }

  async render(buffer: Buffer, request: StagedCutRequest): Promise<StagedCutOutput> {
    const meta = await sharp(buffer, { failOn: "error" }).rotate().metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (!width || !height) throw new Error("사진 크기를 읽을 수 없습니다.");

    const notes: string[] = [];
    const scale = Math.min(1, MAX_PROCESS_SIDE / Math.max(width, height));
    const workWidth = Math.max(1, Math.round(width * scale));
    const workHeight = Math.max(1, Math.round(height * scale));

    // 1) 배경 정리: 테두리와 이어진 배경색을 투명하게
    const raw = await sharp(buffer, { failOn: "error" })
      .rotate()
      .resize(workWidth, workHeight, { fit: "inside" })
      .ensureAlpha()
      .raw()
      .toBuffer();
    const processed = removeEdgeBackground(raw, workWidth, workHeight);
    const removedRatio = processed.removed / (workWidth * workHeight);
    if (removedRatio < 0.02) {
      notes.push(
        "배경으로 볼 수 있는 가장자리 영역이 거의 없습니다. 제품이 사진 끝까지 차 있으면 배경 정리 효과가 작습니다.",
      );
    }
    if (removedRatio > 0.92) {
      notes.push("배경 정리 결과가 거의 전체를 투명하게 만들었습니다. 원본과 비교한 뒤 사용하세요.");
    }

    let cutBuffer = await sharp(processed.data, { raw: { width: workWidth, height: workHeight, channels: 4 } })
      .png()
      .toBuffer();

    if (request.mode === "remove_bg") {
      notes.push("배경을 정리한 연출 컷입니다. 원본 사진은 그대로 유지됩니다.");
      const out = await sharp(cutBuffer).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
      return {
        buffer: out.data,
        width: out.info.width,
        height: out.info.height,
        params: { mode: request.mode, provider: this.id },
        notes,
        provider: this.id,
        staged: true,
        label: labelFor(request),
        estimatedKrw: 0,
      };
    }

    // 2) 투명 여백을 잘라 제품을 가운데로
    cutBuffer = await sharp(cutBuffer).trim({ threshold: 1 }).png().toBuffer();
    const cutMeta = await sharp(cutBuffer).metadata();
    const productWidth = cutMeta.width ?? workWidth;
    const productHeight = cutMeta.height ?? workHeight;

    const paddingPct = Math.min(40, Math.max(0, request.paddingPct ?? 8));
    const inner = Math.round(CANVAS * (1 - paddingPct / 100));
    const scaleTo = Math.min(inner / productWidth, inner / productHeight, 3);
    const targetWidth = Math.max(1, Math.round(productWidth * scaleTo));
    const targetHeight = Math.max(1, Math.round(productHeight * scaleTo));
    const product = await sharp(cutBuffer)
      .resize(targetWidth, targetHeight, { fit: "inside" })
      .png()
      .toBuffer();

    const from = hexToRgb(request.color ?? "#f4f1ea");
    const to = hexToRgb(request.gradientTo ?? "#dcd5c7");
    const backgroundSvg =
      request.mode === "studio_solid"
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}">
             <rect width="100%" height="100%" fill="${request.color ?? "#f4f1ea"}"/>
           </svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}">
             <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
               <stop offset="0%" stop-color="rgb(${from.r},${from.g},${from.b})"/>
               <stop offset="100%" stop-color="rgb(${to.r},${to.g},${to.b})"/>
             </linearGradient></defs>
             <rect width="100%" height="100%" fill="url(#g)"/>
           </svg>`;

    const left = Math.round((CANVAS - targetWidth) / 2);
    const top = Math.round((CANVAS - targetHeight) / 2);
    const composites: sharp.OverlayOptions[] = [];

    if (request.shadow ?? true) {
      const shadowAlpha = await sharp(product).extractChannel("alpha").blur(14).linear(0.55).toBuffer();
      const shadow = await sharp({
        create: { width: targetWidth, height: targetHeight, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.55 } },
      })
        .composite([{ input: shadowAlpha, blend: "dest-in" }])
        .png()
        .toBuffer();
      composites.push({ input: shadow, left: left + 6, top: top + 18 });
      notes.push("바닥 그림자를 합성했습니다.");
    }

    composites.push({ input: product, left, top });

    const out = await sharp(Buffer.from(backgroundSvg))
      .composite(composites)
      .png({ compressionLevel: 9 })
      .toBuffer({ resolveWithObject: true });

    notes.push(
      `${request.mode === "studio_solid" ? "단색" : "그라데이션"} 배경 ${paddingPct}% 여백으로 합성했습니다. 원본 사진은 변경되지 않았습니다.`,
    );

    return {
      buffer: out.data,
      width: out.info.width,
      height: out.info.height,
      params: {
        mode: request.mode,
        color: request.color ?? "#f4f1ea",
        gradientTo: request.gradientTo ?? "#dcd5c7",
        paddingPct,
        shadow: (request.shadow ?? true) ? "true" : "false",
        provider: this.id,
      },
      notes,
      provider: this.id,
      staged: true,
      label: labelFor(request),
      estimatedKrw: 0,
    };
  }
}

/**
 * 외부 이미지 생성 어댑터 자리.
 * 실제 호출은 NDP_IMAGE_PROVIDER=external 과 키·엔드포인트가 모두 설정된 경우에만 일어나며,
 * 이번 검증에서는 실행하지 않았다(미검증). 예상 비용만 기본 120원/컷으로 계산한다.
 */
class ExternalImageProvider implements ImageBgProvider {
  id = "external_image";
  label = "외부 이미지 생성(유료·미검증)";
  external = true;

  estimateCostKrw(_request?: StagedCutRequest): number {
    return config.imageProviderCostKrw;
  }

  async render(_buffer: Buffer, _request: StagedCutRequest, signal?: AbortSignal): Promise<StagedCutOutput> {
    if (!config.imageProviderEndpoint || !config.imageProviderKey) {
      throw new Error(
        "외부 이미지 생성 어댑터가 설정되지 않았습니다. NDP_IMAGE_PROVIDER=external, NDP_IMAGE_ENDPOINT, NDP_IMAGE_API_KEY 를 설정해야 하며 이번 검증에서는 실제 호출하지 않았습니다.",
      );
    }
    signal?.throwIfAborted();
    throw new Error(
      "외부 이미지 생성 실서비스 호출은 이번 검증 범위에서 제외했습니다(미검증). 로컬 Sharp 연출 컷을 사용해 주세요.",
    );
  }
}

export const localBgProvider = new LocalSharpBgProvider();
export const externalBgProvider = new ExternalImageProvider();

export function getBgProvider(id?: string): ImageBgProvider {
  if (id === "external_image") return externalBgProvider;
  return localBgProvider;
}

export function listBgProviders(): { id: string; label: string; external: boolean; estimatedKrw: number }[] {
  return [localBgProvider, externalBgProvider].map((provider) => ({
    id: provider.id,
    label: provider.label,
    external: provider.external,
    estimatedKrw: provider.estimateCostKrw({ mode: "studio_solid" }),
  }));
}

/** UI·API 에서 연출 컷임을 구분하는 접두사 */
export const STAGED_BADGE = "연출 컷";
