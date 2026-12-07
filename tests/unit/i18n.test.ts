import { describe, expect, it } from "vitest";
import { createBlock } from "@/lib/domain/blocks";
import { getTemplate } from "@/lib/domain/templates";
import type { AnyBlock } from "@/lib/domain/types";
import {
  applyApprovedConversions,
  approveConversion,
  createLocalization,
  detectUnitConversions,
  findNumberLockViolations,
  updateLocalization,
} from "@/lib/i18n/service";
import { numericTokens, translateText } from "@/lib/i18n/provider";
import { makeProject } from "./helpers";

async function buildSource() {
  const { project, repos } = await makeProject({ photos: 1, title: "스테인리스 텀블러 500mL" });
  const template = getTemplate(project.templateId);
  const points = createBlock("points", template, 0);
  points.id = `${project.id}-points`;
  points.projectId = project.id;
  points.data = {
    title: "이런 점이 좋아요",
    items: [
      { title: "용량", body: "500mL 스테인리스 텀블러" },
      { title: "보온", body: "보온 6시간" },
    ],
  };
  const spec = createBlock("spec", template, 1);
  spec.id = `${project.id}-spec`;
  spec.projectId = project.id;
  spec.data = {
    title: "상품 정보",
    rows: [{ label: "용량", value: "500mL" }, { label: "무게", value: "300g" }],
    showOptions: true,
  };
  repos.blocks.replaceAll(project.id, [points, spec]);
  return { project, repos, points, spec };
}

describe("2차 — 다국어 버전과 수치·단위 잠금", () => {
  it("번역해도 500mL·300g 같은 수치·단위는 그대로 남는다", async () => {
    const { project, repos } = await buildSource();
    const localization = await createLocalization(repos, project, "en");
    const text = JSON.stringify(localization.blocks);
    expect(text).toContain("500mL");
    expect(text).toContain("300g");
    expect(localization.title).toContain("500mL");
    expect(localization.title).toContain("tumbler");
    expect(findNumberLockViolations(repos.blocks.list(project.id), localization.blocks)).toHaveLength(0);
  });

  it("번역본에서 숫자를 바꾸면 저장을 거부한다", async () => {
    const { project, repos } = await buildSource();
    const localization = await createLocalization(repos, project, "en");
    const tampered = localization.blocks.map((block) =>
      block.type === "spec"
        ? { ...block, data: { ...block.data, rows: block.data.rows.map((row) => ({ ...row, value: row.value.replace("500mL", "600mL") })) } }
        : block,
    ) as AnyBlock[];
    expect(() => updateLocalization(repos, project, "en", { blocks: tampered })).toThrow(/수치·단위/);
    expect(repos.localizations.get(project.id, "en")?.blocks).toEqual(localization.blocks);
  });

  it("단위 변환은 후보로만 두고 승인 후에만 출력에 반영한다", async () => {
    const { project, repos } = await buildSource();
    const localization = await createLocalization(repos, project, "en");
    const ml = localization.conversions.find((conversion) => conversion.original.includes("500mL"));
    expect(ml).toBeTruthy();
    expect(ml?.converted).toContain("16.9 fl oz");
    expect(ml?.approved).toBe(false);

    const before = applyApprovedConversions(localization.blocks, localization.conversions);
    expect(JSON.stringify(before)).toContain("500mL");
    expect(JSON.stringify(before)).not.toContain("fl oz");

    const approved = approveConversion(repos, project, "en", ml!.id, true);
    const after = applyApprovedConversions(approved.blocks, approved.conversions);
    expect(JSON.stringify(after)).toContain("500 mL (16.9 fl oz)");
  });

  it("일본어는 미터법이라 변환 후보를 만들지 않는다", async () => {
    const { project, repos } = await buildSource();
    const localization = await createLocalization(repos, project, "ja");
    expect(localization.conversions).toHaveLength(0);
    expect(JSON.stringify(localization.blocks)).toContain("500mL");
  });

  it("번역 제목·텍스트 사전 치환과 수치 보호가 동작한다", () => {
    expect(translateText("배송·교환 안내", "en")).toBe("Shipping & returns");
    expect(translateText("스테인리스 텀블러 500mL", "en")).toContain("500mL");
    expect(translateText("스테인리스 텀블러 500mL", "ja")).toContain("500mL");
    expect(numericTokens("500mL 300g 848px 16.9 fl oz")).toHaveLength(4);
  });

  it("번역 후보 감지: 300g 은 10.58 oz 후보가 된다", () => {
    const block = createBlock("spec", getTemplate("living"), 0);
    block.data = { title: "상품 정보", rows: [{ label: "무게", value: "300g" }], showOptions: true };
    const conversions = detectUnitConversions([block], "en");
    expect(conversions.some((conversion) => conversion.converted.includes("10.58 oz"))).toBe(true);
  });
});
