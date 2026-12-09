import { describe, expect, test } from "vitest";
import {
  applyTemplateSwitch,
  hasTemplateIntent,
  matchTemplateId,
  templateSuggestions,
} from "@/lib/ai/commandPlan";
import { createBlock } from "@/lib/domain/blocks";
import { getTemplate, TEMPLATES } from "@/lib/domain/templates";
import type { AnyBlock } from "@/lib/domain/types";
import { CREDIT_COST, creditBadge, creditSummary, consumesCredit } from "@/lib/domain/credits";

const template = getTemplate("living");
const types = ["hero", "hook", "points", "gallery", "usage", "spec", "components", "faq"] as const;

function blocks(): AnyBlock[] {
  return types.map((type, index) => {
    const block = createBlock(type, template, index);
    return { ...block, id: `b-${type}` } as AnyBlock;
  });
}

describe("템플릿 전체 변경 명령", () => {
  test("'다른 템플릿으로 바꿔줘'를 템플릿 명령으로 읽는다", () => {
    expect(hasTemplateIntent("다른 템플릿으로 변경해줘")).toBe(true);
    expect(hasTemplateIntent("전체 디자인을 패션 스타일로 바꿔줘")).toBe(true);
    expect(hasTemplateIntent("배경을 다크 네이비로 바꿔줘")).toBe(false);
  });

  test("어떤 템플릿인지 알 수 없으면 null 을 돌려주고 후보를 제안한다", () => {
    expect(matchTemplateId("다른 템플릿으로 변경해줘")).toBeNull();
    expect(templateSuggestions().length).toBe(TEMPLATES.length);
    expect(templateSuggestions()[0]).toHaveProperty("name");
  });

  test("템플릿 이름이 있으면 그 프리셋을 고른다", () => {
    expect(matchTemplateId("패션잡화 템플릿으로 바꿔줘")).toBe("fashion");
    expect(matchTemplateId("디지털 스타일로 전체 디자인 바꿔줘")).toBe("digital");
    expect(matchTemplateId("깔끔한 생활용품 디자인으로")).toBe("living");
  });

  test("템플릿을 바꾸면 색감·여백·섹션 순서가 함께 바뀌고 변경 내역이 남는다", () => {
    const target = getTemplate("fashion");
    const before = blocks();
    const applied = applyTemplateSwitch({ blocks: before, palette: null, template }, "fashion");

    expect(applied.templateId).toBe("fashion");
    expect(applied.palette?.background).toBe(target.palette.background);
    expect(applied.changes.length).toBeGreaterThan(1);
    expect(applied.changes[0].kind === "layout" || applied.changes[0].kind === "theme").toBe(true);

    // 패션 템플릿은 갤러리를 포인트보다 먼저 놓는다.
    const order = [...applied.blocks].sort((a, b) => a.orderIndex - b.orderIndex).map((block) => block.type);
    expect(order.indexOf("gallery")).toBeLessThan(order.indexOf("points"));

    // 스타일도 템플릿 팔레트로 다시 칠한다.
    const hero = applied.blocks.find((block) => block.type === "hero")!;
    expect(hero.style.accentColor).toBe(target.palette.primary);
  });
});

describe("크레딧 정책", () => {
  test("이미지 생성만 크레딧을 쓴다", () => {
    expect(CREDIT_COST.project).toBe(1);
    expect(CREDIT_COST.cut).toBe(1);
    expect(CREDIT_COST.gif).toBe(1);
    expect(CREDIT_COST.thumbnail).toBe(1);

    expect(CREDIT_COST.ai_command).toBe(0);
    expect(CREDIT_COST.template).toBe(0);
    expect(CREDIT_COST.direct_edit).toBe(0);
    expect(CREDIT_COST.copy_rewrite).toBe(0);
    expect(CREDIT_COST.export).toBe(0);
  });

  test("한도 소진 시 막아야 하는 동작과 계속 할 수 있는 동작을 구분한다", () => {
    expect(consumesCredit("cut")).toBe(true);
    expect(consumesCredit("ai_command")).toBe(false);
    expect(consumesCredit("template")).toBe(false);
    expect(consumesCredit("export")).toBe(false);
  });

  test("화면 문구", () => {
    expect(creditBadge("ai_command")).toBe("0크레딧");
    expect(creditBadge("cut")).toBe("1크레딧");
    expect(creditSummary("ai_command")).toContain("크레딧 0");
    expect(creditSummary("cut", 3)).toContain("남은 3");
  });
});

describe("크레딧이 없어도 편집은 계속된다", () => {
  test("한도를 다 쓴 상태에서도 AI 명령·템플릿 변경은 적용된다 (402 없음)", async () => {
    const { runCommand } = await import("@/lib/ai/commandEditor");
    const { planOverview, spendExtraCredit } = await import("@/lib/plans/service");
    const { createBlock } = await import("@/lib/domain/blocks");
    const { makeProject } = await import("./helpers");

    const { project, repos } = await makeProject({ photos: 1, templateId: "living" });
    const template = getTemplate("living");
    const blocks = (["hero", "hook", "points", "gallery", "usage", "spec", "components", "faq"] as const).map(
      (type, index) => ({ ...createBlock(type, template, index), id: `b-${type}`, projectId: project.id }) as AnyBlock,
    );
    repos.blocks.replaceAll(project.id, blocks);

    // 무료 플랜 1건을 이미 쓴 상태(추가 크레딧까지 소진)로 만든다.
    repos.settings.set(`plan:${project.ownerKey}`, "free");
    spendExtraCredit(repos, project.ownerKey, 10);
    expect(planOverview(repos, project.ownerKey).usage.remaining).toBe(0);

    const result = await runCommand(repos, project, repos.blocks.list(project.id), [], "용도 변경 없이 그대로", null);
    expect(result.changes.length).toBeGreaterThanOrEqual(0); // 402 로 막히지 않는다

    const switched = await runCommand(repos, project, repos.blocks.list(project.id), [], "패션잡화 템플릿으로 바꿔줘", null);
    expect(switched.provider).toBe("template_preset");
    expect(switched.changes.length).toBeGreaterThan(0);
  });
});
