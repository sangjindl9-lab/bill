import sharp from "sharp";
import { config, hasVisionProvider } from "@/lib/config";
import { geminiText, openaiChat, withProviderChain } from "@/lib/ai/providers";
import type { PaletteOverride } from "@/lib/domain/types";

/**
 * 레퍼런스 이미지에서 상세페이지에 쓸 색감을 뽑는다.
 * - 키가 있으면 Vision AI(Gemini → OpenAI)가 색·무드를 읽고,
 * - 키가 없거나 실패하면 로컬 색상 추출(sharp)로 같은 형식의 결과를 만든다.
 * 두 경로 모두 API 비용은 0원(로컬) 또는 텍스트 1회(외부, 예산 설정 시)다.
 */

function hex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
}

function parseHex(value: string): [number, number, number] {
  const clean = value.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((char) => char + char).join("") : clean;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function luminance(color: string): number {
  const [r, g, b] = parseHex(color);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function saturation(color: string): number {
  const [r, g, b] = parseHex(color);
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  return max === 0 ? 0 : (max - min) / max;
}

export interface PaletteCandidate {
  color: string;
  share: number;
}

export async function extractPaletteCandidates(buffer: Buffer): Promise<PaletteCandidate[]> {
  const { data, info } = await sharp(buffer)
    .rotate()
    .resize({ width: 96, height: 96, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
  const total = info.width * info.height;
  for (let index = 0; index < total; index += 1) {
    const r = data[index * info.channels];
    const g = data[index * info.channels + 1];
    const b = data[index * info.channels + 2];
    // 32 단위로 묶어 비슷한 색을 하나로 센다.
    const key = `${Math.round(r / 32)}-${Math.round(g / 32)}-${Math.round(b / 32)}`;
    const current = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    current.count += 1;
    current.r += r;
    current.g += g;
    current.b += b;
    buckets.set(key, current);
  }

  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((bucket) => ({
      color: hex(bucket.r / bucket.count, bucket.g / bucket.count, bucket.b / bucket.count),
      share: bucket.count / total,
    }));
}

function moodOf(candidates: PaletteCandidate[]): string {
  if (candidates.length === 0) return "깔끔한 기본";
  const main = candidates[0].color;
  const light = luminance(main);
  const sat = saturation(main);
  if (light < 0.35) return "고급스러운 다크";
  if (light > 0.82 && sat < 0.12) return "미니멀·화이트";
  if (sat > 0.45) return "생기 있는 컬러";
  if (light > 0.6) return "부드럽고 따뜻한";
  return "차분한 뉴트럴";
}

function paletteFromCandidates(candidates: PaletteCandidate[], sourceName?: string): PaletteOverride {
  const colors = candidates.map((item) => item.color);
  const backgroundCandidate = [...colors].sort((a, b) => luminance(b) - luminance(a))[0] ?? "#f6f4ef";
  const background = luminance(backgroundCandidate) > 0.75 ? backgroundCandidate : "#f6f4ef";
  const text = luminance(background) > 0.55 ? "#1d1b18" : "#ffffff";

  const colorful = colors
    .filter((color) => luminance(color) > 0.12 && luminance(color) < 0.9)
    .sort((a, b) => saturation(b) - saturation(a));
  const primary = colorful[0] ?? colors[0] ?? "#0f172a";
  const accent =
    colorful.find((color) => color !== primary && Math.abs(luminance(color) - luminance(primary)) > 0.08) ??
    colorful[1] ??
    primary;

  return {
    primary: luminance(primary) > 0.85 ? "#0f172a" : primary,
    accent: accent === primary ? (luminance(primary) > 0.5 ? "#b4552a" : "#c8874a") : accent,
    background,
    text,
    mood: moodOf(candidates),
    sourceName,
  };
}

const SYSTEM = [
  "너는 한국 쇼핑몰 상세페이지의 색감 디자이너다.",
  "레퍼런스 이미지의 전체 톤을 읽고, 상세페이지에 적용할 팔레트를 JSON 하나로만 답한다.",
  '형식: {"primary":"#hex","accent":"#hex","background":"#hex","text":"#hex","mood":"짧은 한국어 무드"}',
  "primary는 이미지의 대표 색, accent는 포인트 색, background는 가장 밝은 바탕색, text는 바탕 위에서 읽히는 글자색이다.",
].join("\n");

function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("팔레트 응답을 읽지 못했습니다.");
  return JSON.parse(text.slice(start, end + 1));
}

export async function extractPalette(
  buffer: Buffer,
  sourceName?: string,
  options: { allowRemote?: boolean } = {},
): Promise<{ palette: PaletteOverride; provider: string; model: string }> {
  const localCandidates = await extractPaletteCandidates(buffer);

  if (options.allowRemote !== false && hasVisionProvider() && !config.aiMock) {
    try {
      const mime = (await sharp(buffer).metadata()).format === "png" ? "image/png" : "image/jpeg";
      const chain = await withProviderChain<PaletteOverride>(async (provider) => {
        let text: string;
        if (provider === "gemini") {
          text = await geminiText({
            model: config.geminiTextModel,
            system: SYSTEM,
            parts: [
              { text: "이 레퍼런스 이미지의 색감을 읽어 팔레트 JSON으로 답해 주세요." },
              { inlineData: { mimeType: mime, data: buffer.toString("base64") } },
            ],
            temperature: 0.2,
            json: true,
            timeoutMs: 30_000,
          });
        } else {
          text = await openaiChat({
            model: config.openaiTextModel,
            system: SYSTEM,
            parts: [
              { type: "text", text: "이 레퍼런스 이미지의 색감을 읽어 팔레트 JSON으로 답해 주세요." },
              { type: "image_url", image_url: { url: `data:${mime};base64,${buffer.toString("base64")}`, detail: "low" } },
            ],
            temperature: 0.2,
            json: true,
            timeoutMs: 30_000,
          });
        }
        const parsed = parseJson(text) as Record<string, string>;
        const valid = ["primary", "accent", "background", "text"].every((key) => /^#[0-9a-fA-F]{6}$/.test(parsed[key] ?? ""));
        if (!valid) throw new Error("팔레트 형식이 올바르지 않습니다.");
        return {
          value: {
            primary: parsed.primary,
            accent: parsed.accent,
            background: parsed.background,
            text: parsed.text,
            mood: (parsed.mood ?? "레퍼런스 톤").slice(0, 30),
            sourceName,
          },
          model: provider === "gemini" ? config.geminiTextModel : config.openaiTextModel,
        };
      });
      return { palette: chain.value, provider: chain.provider, model: chain.model };
    } catch {
      // Vision 호출이 실패해도 로컬 추출 결과로 계속 진행한다.
    }
  }

  return { palette: paletteFromCandidates(localCandidates, sourceName), provider: "local_palette", model: "local" };
}

/** 이미지에서 뽑은 팔레트를 블록 기본 스타일에 적용한다. */
export function applyPaletteToBlocks<T extends { style: Record<string, unknown> }>(blocks: T[], palette: PaletteOverride): T[] {
  return blocks.map((block, index) => ({
    ...block,
    style: {
      ...block.style,
      backgroundColor: index % 2 === 0 ? palette.background : "#ffffff",
      textColor: luminance(block.style.backgroundColor as string) > 0.55 ? palette.text : (block.style.textColor as string),
      accentColor: palette.primary,
    },
  }));
}
