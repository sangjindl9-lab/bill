import { describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  applyCommandPlan,
  localCommandPlan,
  messageFor,
  normalizeColor,
  remoteToPlan,
  type CommandPlan,
} from "@/lib/ai/commandPlan";
import { runCommand, undoCommand } from "@/lib/ai/commandEditor";
import { createBlock, emptyDataFor, validateBlockData } from "@/lib/domain/blocks";
import { getTemplate } from "@/lib/domain/templates";
import type { AnyBlock, AnyBlock as Block } from "@/lib/domain/types";
import { makeProject } from "./helpers";

function seedBlocks(repos: Awaited<ReturnType<typeof makeProject>>["repos"], projectId: string, templateId = "living"): AnyBlock[] {
  const template = getTemplate(templateId);
  const types = ["hero", "hook", "points", "usage", "spec", "faq"] as const;
  const blocks = types.map((type, index) => {
    const draft = createBlock(type, template, index);
    const data = draft.data as Record<string, unknown>;
    if (type === "hero") Object.assign(data, { heading: "스테인리스 텀블러 500mL", subheading: "12시간 보온", badge: "BEST" });
    if (type === "hook") {
      Object.assign(data, {
        eyebrow: "WHY THIS",
        title: "매일 아침 따뜻한 커피를 오래 즐길 수 있도록 만든 진공 단열 텀블러입니다",
        body: "입구가 넓어 세척이 쉽고, 500mL 용량으로 사무실에서도 넉넉합니다.",
        bullets: ["12시간 보온", "누수 방지 캡"],
      });
    }
    if (type === "points") {
      Object.assign(data, { title: "이런 점이 좋아요", items: [{ title: "진공 단열", body: "12시간 보온", tag: "POINT 01" }] });
    }
    if (type === "usage") Object.assign(data, { title: "사용 방법", steps: ["뚜껑을 열고 음료를 담습니다", "캡을 잠급니다"] });
    if (type === "spec") Object.assign(data, { title: "상품 정보", rows: [{ label: "용량", value: "500mL" }], showOptions: true });
    if (type === "faq") {
      Object.assign(data, {
        title: "배송·교환 안내",
        items: [{ q: "세척기 사용 가능한가요?", a: "손세척을 권장합니다." }],
        shipping: "평일 오후 2시 이전 결제 시 당일 출고",
        exchange: "수령 후 7일 이내 교환 가능",
      });
    }
    const block: AnyBlock = {
      ...draft,
      id: randomUUID(),
      projectId,
      data: data as AnyBlock["data"],
      updatedAt: new Date().toISOString(),
    } as AnyBlock;
    repos.blocks.insert(block);
    return block;
  });
  return repos.blocks.list(projectId);
}

function contextOf(blocks: AnyBlock[], palette = null as null | Record<string, string>) {
  return {
    blocks,
    palette: palette as never,
    template: getTemplate("living"),
  };
}

describe("블록 data 검증", () => {
  test("일부 키만 보내도 기본값으로 채워 저장된다 (수동 편집 저장 400 방지)", () => {
    const result = validateBlockData("hero", { heading: "제목만 있는 표지" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({ heading: "제목만 있는 표지", subheading: "", badge: "", imagePhotoId: null });
    }
    const faq = validateBlockData("faq", { title: "FAQ" });
    expect(faq.ok).toBe(true);
    if (faq.ok) expect(faq.data).toMatchObject({ title: "FAQ", items: [], shipping: "", exchange: "" });
  });
});

describe("색상 이름·HEX 정규화", () => {
  test("한글 색 이름과 HEX 를 모두 받아들인다", () => {
    expect(normalizeColor("네이비")).toBe("#1B2A4A");
    expect(normalizeColor("골드")).toBe("#C8A165");
    expect(normalizeColor("#1b2a4a")).toBe("#1B2A4A");
    expect(normalizeColor("#abc")).toBe("#AABBCC");
    expect(normalizeColor("없는색")).toBeNull();
  });
});

describe("통합 명령 계획 — 색상·스타일·배치·문구", () => {
  test("다크 네이비 + 골드 명령은 전체 팔레트와 블록 배경·글자색을 함께 바꾼다", () => {
    const blocks = seedBlocks(createRepos(), "p-theme");
    const plan = localCommandPlan("전체 색감을 고급스러운 다크 네이비와 골드 포인트로 바꿔줘", blocks);
    expect(plan.themePatch?.accent).toBe("#C8A165");
    expect(plan.themePatch?.background).toBe("#0F1420");

    const applied = applyCommandPlan(contextOf(blocks), plan);
    expect(applied.changes.some((change) => change.kind === "theme")).toBe(true);
    expect(applied.palette?.background).toBe("#0F1420");
    expect(applied.palette?.accent).toBe("#C8A165");
    for (const block of applied.blocks) {
      expect(block.style.backgroundColor.toUpperCase()).toBe("#0F1420");
      expect(block.style.textColor.toUpperCase()).toBe("#F3F1EA");
    }
  });

  test("“사용법을 스펙표 위로”는 기준 블록을 찾아 moveBefore 로 만든다", () => {
    const blocks = seedBlocks(createRepos(), "p-layout");
    const plan = localCommandPlan("사용법 섹션을 스펙표 위로 올려줘", blocks);
    expect(plan.layoutPatches).toHaveLength(1);
    expect(plan.layoutPatches[0].op).toBe("moveBefore");
    expect(plan.layoutPatches[0].relativeToBlockId).toBe(blocks.find((block) => block.type === "spec")!.id);

    const applied = applyCommandPlan(contextOf(blocks), plan);
    const order = [...applied.blocks].sort((a, b) => a.orderIndex - b.orderIndex).map((block) => block.type);
    expect(order.indexOf("usage")).toBeLessThan(order.indexOf("spec"));
    expect(applied.changes[0].detail).toContain("상품 정보 위로");
  });

  test("“스펙표를 맨 위로”는 실제로 첫 블록으로 옮긴다", () => {
    const blocks = seedBlocks(createRepos(), "p-layout-top");
    const plan = localCommandPlan("스펙표를 맨 위로 올려줘", blocks);
    const applied = applyCommandPlan(contextOf(blocks), plan);
    const order = [...applied.blocks].sort((a, b) => a.orderIndex - b.orderIndex).map((block) => block.type);
    expect(order[0]).toBe("spec");
    expect(applied.changes[0].kind).toBe("layout");
  });

  test("“FAQ 숨겨줘”는 해당 블록만 숨기고 순서는 유지한다", () => {
    const blocks = seedBlocks(createRepos(), "p-hide");
    const plan = localCommandPlan("FAQ 섹션을 숨겨줘", blocks);
    const applied = applyCommandPlan(contextOf(blocks), plan);
    const faq = applied.blocks.find((block) => block.type === "faq")!;
    expect(faq.visible).toBe(false);
    expect(applied.blocks.filter((block) => !block.visible)).toHaveLength(1);
    expect(applied.blocks).toHaveLength(blocks.length);
  });

  test("“후킹 제목 크게 가운데 정렬”은 글자 배율과 정렬만 바꾼다", () => {
    const blocks = seedBlocks(createRepos(), "p-style");
    const plan = localCommandPlan("후킹 제목을 크게 하고 가운데 정렬해줘", blocks);
    const applied = applyCommandPlan(contextOf(blocks), plan);
    const hook = applied.blocks.find((block) => block.type === "hook")!;
    expect(hook.style.fontScale).toBe(1.25);
    expect(hook.style.align).toBe("center");
    const points = applied.blocks.find((block) => block.type === "points")!;
    expect(points.style.fontScale).not.toBe(1.25);
    expect(applied.changes.every((change) => change.kind === "style")).toBe(true);
  });

  test("문구 명령은 숫자·단위를 유지하고 여러 블록을 한 번에 고친다", () => {
    const blocks = seedBlocks(createRepos(), "p-copy");
    const plan = localCommandPlan("문구 전체 짧게", blocks);
    expect(plan.copyPatches.length).toBeGreaterThan(1);
    const applied = applyCommandPlan(contextOf(blocks), plan);
    const hero = applied.blocks.find((block) => block.type === "hero")!;
    expect(JSON.stringify(hero.data)).toContain("500mL");
    expect(applied.changes.every((change) => change.kind === "copy")).toBe(true);
    expect(messageFor(applied.changes, [])).toContain("고쳤습니다");
  });

  test("한 명령에 색상·배치·문구가 섞이면 네 가지가 모두 적용된다", () => {
    const blocks = seedBlocks(createRepos(), "p-mixed");
    const plan: CommandPlan = {
      copyPatches: [{ blockId: blocks.find((block) => block.type === "hook")!.id, data: { title: "더 짧은 제목" } }],
      themePatch: { primary: "#1B2A4A", accent: "#C8A165", background: "#0F1420", text: "#F3F1EA" },
      stylePatches: [{ blockId: blocks.find((block) => block.type === "hook")!.id, fontScale: 1.25, align: "center" }],
      layoutPatches: [
        { blockId: blocks.find((block) => block.type === "usage")!.id, op: "moveBefore", relativeToBlockId: blocks.find((block) => block.type === "spec")!.id },
      ],
    };
    const applied = applyCommandPlan(contextOf(blocks), plan);
    const kinds = new Set(applied.changes.map((change) => change.kind));
    expect(kinds.has("copy")).toBe(true);
    expect(kinds.has("theme")).toBe(true);
    expect(kinds.has("style")).toBe(true);
    expect(kinds.has("layout")).toBe(true);
    const hook = applied.blocks.find((block) => block.type === "hook")!;
    expect((hook.data as { title: string }).title).toBe("더 짧은 제목");
    expect(hook.style.align).toBe("center");
  });

  test("잘못된 값은 잘라서 적용한다 (글자 배율·여백·이미지 둥글기)", () => {
    const blocks = seedBlocks(createRepos(), "p-clamp");
    const applied = applyCommandPlan(contextOf(blocks), {
      copyPatches: [],
      themePatch: null,
      stylePatches: [
        {
          blockId: blocks.find((block) => block.type === "hero")!.id,
          fontScale: 9,
          paddingY: -10,
          imageRadius: 200,
          imageLayout: "card",
        },
      ],
      layoutPatches: [],
    });
    const hero = applied.blocks.find((block) => block.type === "hero")!;
    expect(hero.style.fontScale).toBe(1.5);
    expect(hero.style.paddingY).toBe(0);
    expect(hero.style.imageRadius).toBe(48);
    expect(hero.style.imageLayout).toBe("card");
  });

  test("AI JSON 은 블록 id·종류 이름을 모두 블록으로 해석한다", () => {
    const blocks = seedBlocks(createRepos(), "p-remote");
    const plan = remoteToPlan(
      {
        theme: { accent: "민트", mood: "민트" },
        style: [{ block: "hook", align: "right", paddingY: 72 }],
        layout: [{ block: "usage", op: "move_before", relativeTo: "spec" }],
      },
      blocks,
    );
    expect(plan.themePatch?.accent).toBe("#7FD1B9");
    expect(plan.stylePatches[0].blockId).toBe(blocks.find((block) => block.type === "hook")!.id);
    expect(plan.layoutPatches[0].op).toBe("moveBefore");
    expect(plan.layoutPatches[0].relativeToBlockId).toBe(blocks.find((block) => block.type === "spec")!.id);
  });
});

describe("AI 명령 실행·되돌리기 (DB)", () => {
  test("명령을 적용하고 되돌리면 문구·색상·배치가 전부 원래대로 돌아온다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "명령 테스트 텀블러" });
    const before = seedBlocks(repos, project.id);
    const beforeOrder = before.map((block) => block.type);

    const result = await runCommand(
      repos,
      project,
      repos.blocks.list(project.id),
      [],
      "전체 색감을 다크 네이비와 골드로 바꾸고, 사용법을 스펙표 위로 올리고, 후킹 제목을 크게 해줘",
      null,
    );

    expect(result.changes.length).toBeGreaterThan(2);
    expect(result.provider).toBe("local_rule_parser");
    expect(result.costKrw).toBe(0);
    const after = repos.blocks.list(project.id);
    expect(repos.projects.get(project.id)?.palette?.accent).toBe("#C8A165");
    expect(after.find((block) => block.type === "hook")!.style.fontScale).toBe(1.25);
    const afterOrder = after.map((block) => block.type);
    expect(afterOrder.indexOf("usage")).toBeLessThan(afterOrder.indexOf("spec"));

    const undo = undoCommand(repos, repos.projects.get(project.id)!, result.runId);
    expect(undo.restored).toBe(true);
    const restored = repos.blocks.list(project.id);
    expect(restored.map((block) => block.type)).toEqual(beforeOrder);
    expect(repos.projects.get(project.id)?.palette ?? null).toBeNull();
    const hook = restored.find((block) => block.type === "hook")!;
    expect(hook.style.fontScale).toBe(1);
    expect((hook.data as { title: string }).title).toContain("진공 단열 텀블러");
  });

  test("문구를 바꿀 수 없는 빈 데이터에는 아무것도 바꾸지 않고 안내 문구를 돌려준다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "빈 명령 텀블러" });
    const template = getTemplate(project.templateId);
    const draft = createBlock("hero", template, 0);
    repos.blocks.insert({ ...draft, id: randomUUID(), projectId: project.id, data: emptyDataFor("hero") as Block["data"] } as AnyBlock);

    const result = await runCommand(repos, project, repos.blocks.list(project.id), [], "색을 하늘색으로 바꿔줘", null);
    // 하늘색은 이름 목록에 없으므로 로컬 규칙은 색을 못 고른다 → 안내만.
    expect(result.changes).toHaveLength(0);
    expect(result.message).toContain("찾지 못했습니다");
  });
});

/** 이 테스트 파일 안에서 DB 없이 블록만 만들기 위한 최소 저장소 */
function createRepos() {
  const store = new Map<string, AnyBlock>();
  return {
    blocks: {
      insert: (block: AnyBlock) => {
        store.set(block.id, block);
      },
      list: (projectId: string) =>
        [...store.values()]
          .filter((block) => block.projectId === projectId)
          .sort((a, b) => a.orderIndex - b.orderIndex),
      get: (projectId: string, id: string) => {
        const block = store.get(id);
        return block && block.projectId === projectId ? block : null;
      },
      update: () => undefined,
      remove: () => undefined,
      replaceAll: () => undefined,
    },
  } as unknown as Awaited<ReturnType<typeof makeProject>>["repos"];
}
