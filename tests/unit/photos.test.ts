import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { analyzeImage, describeVisuals, photoWarnings } from "@/lib/photos/analyze";
import { renderDerivative } from "@/lib/photos/derive";

const FRONT = path.join(process.cwd(), "samples", "tumbler-front.png");

describe("사진 분석", () => {
  it("실제 형식·크기·색상 설명을 읽는다", async () => {
    const analysis = await analyzeImage(fs.readFileSync(FRONT));
    expect(analysis.format).toBe("png");
    expect(analysis.width).toBe(1200);
    expect(analysis.height).toBe(1200);
    expect(analysis.palette.length).toBeGreaterThan(0);
    // 색 설명에는 수치·인증·재질 같은 사실이 없어야 한다
    expect(analysis.visualDescription).not.toMatch(/\d|인증|재질|용량/);
  });

  it("저해상도·흐림·라벨 경고를 만든다", () => {
    const warnings = photoWarnings({ width: 400, height: 400, blurVariance: 10, role: "label" });
    const codes = warnings.map((warning) => warning.code);
    expect(codes).toContain("low_resolution");
    expect(codes).toContain("blurry");
    expect(codes).toContain("label_unreadable");
  });

  it("색 이름만 돌려준다", () => {
    expect(describeVisuals([])).toContain("읽지 못");
    expect(describeVisuals(["#ffffff"])).toContain("흰색");
  });
});

describe("파생본 — 원본 보존·과도한 보정 제한·EXIF 제거", () => {
  it("자르기는 요청 비율대로 결과 크기를 만든다", async () => {
    const original = fs.readFileSync(FRONT);
    const result = await renderDerivative(original, {
      kind: "crop",
      params: { xPct: 10, yPct: 10, wPct: 50, hPct: 50 },
    });
    expect(result.width).toBe(600);
    expect(result.height).toBe(600);
    expect(original.equals(result.buffer)).toBe(false);
  });

  it("회전 ±15°, 밝기 0.8~1.2배를 넘는 요청은 제한하고 알린다", async () => {
    const original = fs.readFileSync(FRONT);
    const rotated = await renderDerivative(original, { kind: "rotate", params: { degrees: 40 } });
    expect(rotated.params.degrees).toBe(15);
    expect(rotated.notes.join(" ")).toContain("15");

    const bright = await renderDerivative(original, { kind: "brightness", params: { factor: 2 } });
    expect(bright.params.factor).toBe(1.2);
    expect(bright.notes.join(" ")).toContain("1.2");
  });

  it("파생본에는 EXIF 메타데이터가 남지 않는다", async () => {
    const withExif = await sharp(fs.readFileSync(FRONT))
      .withMetadata({ exif: { IFD0: { Copyright: "테스트 저작권", Software: "e2e" } } })
      .jpeg()
      .toBuffer();
    const before = await sharp(withExif).metadata();
    expect(before.exif).toBeTruthy();

    const result = await renderDerivative(withExif, {
      kind: "brightness",
      params: { factor: 1.05 },
    });
    const after = await sharp(result.buffer).metadata();
    expect(after.exif).toBeUndefined();
  });
});
