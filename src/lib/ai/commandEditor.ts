import { reserveTextCall } from "@/lib/ai/textGate";
import { randomUUID } from "node:crypto";
import { config, hasVisionProvider } from "@/lib/config";
import { geminiText, openaiChat, withProviderChain } from "@/lib/ai/providers";
import {
  applyCommandPlan,
  applyTemplateSwitch,
  hasTemplateIntent,
  localCommandPlan,
  matchTemplateId,
  messageFor,
  parseRemotePlan,
  remoteToPlan,
  templateSuggestions,
  type CommandChange,
  type CommandPlan,
  type TemplateSuggestion,
} from "@/lib/ai/commandPlan";
import { creditSummary } from "@/lib/domain/credits";
import { getTemplate } from "@/lib/domain/templates";
import { BLOCK_LABEL, type AnyBlock, type Fact, type Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { HttpError } from "@/lib/security/errors";
import { logInfo } from "@/lib/security/redact";

/**
 * 통합 AI 명령 실행기.
 * 자연어 한 줄을 문구·색상·스타일·배치 4가지 patch 로 바꿔 한 번에 적용한다.
 * - Gemini(gemini-3.5-flash-lite) → OpenAI(gpt-4o-mini) 순으로 시도하고,
 *   키가 없거나 실패하면 규칙 기반 로컬 파서로 처리한다(비용 0원).
 * - 적용 전 상태(블록 전체 + 팔레트)를 저장해 두고, 되돌리기 한 번으로 전부 복구한다.
 */

export interface CommandRunResult {
  runId: string;
  instruction: string;
  message: string;
  changes: CommandChange[];
  skipped: string[];
  provider: string;
  model: string;
  costKrw: number;
  createdAt: string;
  /** 이 명령이 쓴 크레딧 안내 (명령·템플릿은 항상 0) */
  credit: string;
  /** 템플릿을 못 고를 때 화면에 띄우는 후보 */
  suggestions?: TemplateSuggestion[];
}

const SYSTEM = [
  "너는 한국 쇼핑몰 상세페이지 편집을 대신하는 어시스턴트다.",
  "사용자의 자연어 명령을 읽고, 아래 4가지 변경만 JSON 으로 돌려준다.",
  '{"copy":[{"block":"블록ID","data":{...블록 data 전체...}}],"theme":{"primary":"#RRGGBB","accent":"#RRGGBB","background":"#RRGGBB","text":"#RRGGBB","mood":"한 단어"},"style":[{"block":"블록ID","fontScale":1.25,"align":"center","paddingY":72,"bgColor":"#RRGGBB","textColor":"#RRGGBB","imageLayout":"card","imageRadius":16}],"layout":[{"block":"블록ID","op":"moveBefore","relativeTo":"블록ID"}],"note":"한 줄 요약"}',
  "규칙:",
  "1) 사용자가 시키지 않은 변경은 넣지 않는다. 해당 없으면 빈 배열 또는 키를 생략한다.",
  "2) block 은 반드시 입력으로 준 블록 id 중 하나를 그대로 쓴다.",
  "3) copy 의 data 는 블록의 data 키 구조를 그대로 유지한 전체 객체다.",
  "4) 숫자·단위·인증·효능·배송 조건은 새로 만들거나 바꾸지 않는다.",
  "5) op 는 moveUp | moveDown | moveBefore | moveAfter | hide | show | duplicate | delete 중 하나.",
  "6) 색은 반드시 #RRGGBB 형식. 색 이름만 말하면 어울리는 HEX 를 직접 고른다.",
  "7) fontScale 은 0.7~1.5, paddingY 는 0~160, align 은 left|center|right.",
  "8) 결과는 설명 없이 JSON 하나로만 답한다.",
].join("\n");

function compactBlocks(blocks: AnyBlock[]) {
  return [...blocks]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((block) => ({
      id: block.id,
      type: block.type,
      label: BLOCK_LABEL[block.type] ?? block.type,
      visible: block.visible,
      style: {
        fontScale: block.style.fontScale ?? 1,
        align: block.style.align,
        paddingY: block.style.paddingY,
        backgroundColor: block.style.backgroundColor,
        textColor: block.style.textColor,
      },
      data: block.data,
    }));
}

async function remotePlan(
  project: Project,
  blocks: AnyBlock[],
  facts: Fact[],
  instruction: string,
): Promise<{ plan: CommandPlan; provider: string; model: string }> {
  const approvedFacts = facts
    .filter((fact) => fact.status === "approved")
    .map((fact) => `${fact.label}: ${fact.value}${fact.unit ? ` ${fact.unit}` : ""}`);
  const payload = JSON.stringify({
    instruction,
    product: project.title,
    palette: project.palette ?? null,
    approvedFacts,
    blocks: compactBlocks(blocks),
  });

  const chain = await withProviderChain<CommandPlan>(async (provider) => {
    if (provider === "gemini") {
      const text = await geminiText({
        model: config.geminiTextModel,
        system: SYSTEM,
        parts: [{ text: payload }],
        temperature: 0.4,
        json: true,
        timeoutMs: 30_000,
      });
      return { value: remoteToPlan(parseRemotePlan(text), blocks), model: config.geminiTextModel };
    }
    const text = await openaiChat({
      model: config.openaiTextModel,
      system: SYSTEM,
      parts: [{ type: "text", text: payload }],
      temperature: 0.4,
      json: true,
      timeoutMs: 30_000,
    });
    return { value: remoteToPlan(parseRemotePlan(text), blocks), model: config.openaiTextModel };
  });

  return { plan: chain.value, provider: `chain_${chain.provider}`, model: chain.model };
}

function restrictToBlock(plan: CommandPlan, blockId: string | null): CommandPlan {
  if (!blockId) return plan;
  return {
    ...plan,
    copyPatches: plan.copyPatches.filter((patch) => patch.blockId === blockId),
    stylePatches: plan.stylePatches.filter((patch) => patch.blockId === blockId),
    layoutPatches: plan.layoutPatches.filter((patch) => patch.blockId === blockId),
  };
}

/** AI 가 빠뜨린 항목(예: 색만 고치고 배치는 안 건드림)은 로컬 규칙으로 메운다. */
function mergePlans(remote: CommandPlan, local: CommandPlan): CommandPlan {
  return {
    copyPatches: remote.copyPatches.length > 0 ? remote.copyPatches : local.copyPatches,
    themePatch: remote.themePatch ?? local.themePatch,
    stylePatches: remote.stylePatches.length > 0 ? remote.stylePatches : local.stylePatches,
    layoutPatches: remote.layoutPatches.length > 0 ? remote.layoutPatches : local.layoutPatches,
    note: remote.note,
  };
}

function planIsEmpty(plan: CommandPlan): boolean {
  return (
    plan.copyPatches.length === 0 &&
    plan.stylePatches.length === 0 &&
    plan.layoutPatches.length === 0 &&
    !plan.themePatch
  );
}

export async function runCommand(
  store: Repositories,
  project: Project,
  blocks: AnyBlock[],
  facts: Fact[],
  instruction: string,
  targetBlockId: string | null,
): Promise<CommandRunResult> {
  const clean = instruction.trim();
  if (clean.length < 2) throw new HttpError(422, "어떻게 바꿀지 한 줄로 적어 주세요.", "instruction_empty");
  if (blocks.length === 0) throw new HttpError(409, "먼저 AI 초안을 만들거나 블록을 추가해 주세요.", "no_blocks");
  if (targetBlockId && !blocks.some((block) => block.id === targetBlockId)) {
    throw new HttpError(404, "고칠 섹션을 찾지 못했습니다.", "block_not_found");
  }

  const template = getTemplate(project.templateId);
  const context = { blocks, palette: project.palette ?? null, template };
  const createdAt = new Date().toISOString();
  const snapshotBase = {
    palette: project.palette ?? null,
    blocks: JSON.parse(JSON.stringify(blocks)) as AnyBlock[],
    templateId: project.templateId,
  };

  const save = (
    applied: { blocks: AnyBlock[]; palette: typeof context.palette; changes: CommandChange[]; skipped: string[] },
    provider: string,
    model: string,
    templateOverride?: string,
  ): string | null => {
    if (applied.changes.length === 0) return null;
    const runId = randomUUID();
    store.transaction(() => {
      store.blocks.replaceAll(project.id, applied.blocks);
      store.projects.update(project.id, { palette: applied.palette });
      if (templateOverride) store.projects.update(project.id, { templateId: templateOverride });
      if (project.status === "approved" || project.status === "downloaded") {
        store.projects.update(project.id, { status: "needs_review" });
      }
      store.aiCommands.insert({
        id: runId,
        projectId: project.id,
        instruction: clean,
        provider,
        model,
        summary: JSON.stringify(applied.changes),
        snapshot: snapshotBase,
        undone: false,
        createdAt,
      });
    });
    return runId;
  };

  /* 1) 템플릿(전체 디자인) 교체 명령 — 색감·여백·섹션 순서를 한 번에 바꾼다. */
  if (hasTemplateIntent(clean)) {
    const target = matchTemplateId(clean);
    if (!target) {
      return {
        runId: "",
        instruction: clean,
        message:
          "어떤 템플릿으로 바꿀지 골라 주세요. 아래 후보 중 하나를 누르면 색감·여백·섹션 순서가 한 번에 바뀌고, 마음에 들지 않으면 되돌릴 수 있습니다.",
        changes: [],
        skipped: [],
        provider: "template_preset",
        model: "suggest",
        costKrw: 0,
        createdAt,
        credit: creditSummary("template"),
        suggestions: templateSuggestions(),
      };
    }
    const switched = applyTemplateSwitch(context, target);
    const runId = save(switched, "template_preset", target, target) ?? "";
    logTemplateSwitch(project.id, target);
    return {
      runId,
      instruction: clean,
      message: `${getTemplate(target).name} 템플릿으로 전체 디자인을 바꿨습니다. 색감·여백·서체 위계가 함께 바뀌었고, 섹션 순서는 13섹션 설득 흐름(Hero → Pain → … → CTA)을 그대로 따릅니다. 되돌리기로 한 번에 복구할 수 있습니다.`,
      changes: switched.changes,
      skipped: switched.skipped,
      provider: "template_preset",
      model: target,
      costKrw: 0,
      createdAt,
      credit: creditSummary("template"),
    };
  }

  let plan: CommandPlan | null = null;
  let provider = "local_rule_parser";
  let model = "local";

  const ticket = hasVisionProvider() ? reserveTextCall(store, project, "ai-command") : null;
  if (ticket) {
    try {
      const remote = await remotePlan(project, blocks, facts, clean);
      ticket.succeed();
      const local = restrictToBlock(localCommandPlan(clean, blocks), targetBlockId);
      const candidate = restrictToBlock(mergePlans(remote.plan, local), targetBlockId);
      if (!planIsEmpty(candidate)) {
        plan = candidate;
        provider = remote.provider;
        model = remote.model;
      }
    } catch (error) {
      ticket.fail(error instanceof Error ? error.message : "AI 명령 호출 실패");
      plan = null;
    }
  }

  let applied = plan ? applyCommandPlan(context, plan) : null;
  if (!applied || applied.changes.length === 0) {
    const fallback = restrictToBlock(localCommandPlan(clean, blocks), targetBlockId);
    const localApplied = applyCommandPlan(context, fallback);
    if (localApplied.changes.length > 0 || !applied) {
      applied = localApplied;
      provider = plan ? `${provider}+local_rules` : "local_rule_parser";
      model = plan ? `${model}+local` : "local";
    }
  }

  const finalApplied = applied ?? {
    blocks,
    palette: project.palette ?? null,
    changes: [] as CommandChange[],
    skipped: [] as string[],
  };
  const runId = save(finalApplied, provider, model) ?? "";

  return {
    runId,
    instruction: clean,
    message: messageFor(finalApplied.changes, finalApplied.skipped),
    changes: finalApplied.changes,
    skipped: finalApplied.skipped,
    provider,
    model,
    costKrw: 0,
    createdAt,
    credit: creditSummary("ai_command"),
    suggestions: finalApplied.changes.length === 0 ? templateSuggestions() : undefined,
  };
}

function logTemplateSwitch(projectId: string, templateId: string): void {
  // 관리자 로그에서 템플릿 교체 이력을 남긴다(키·개인정보 없음).
  logInfo("template_switch", { projectId, templateId });
}

export interface UndoResult {
  restored: boolean;
  instruction: string;
  changes: CommandChange[];
  runId: string | null;
}

export function undoCommand(store: Repositories, project: Project, runId: string | null): UndoResult {
  const run = runId ? store.aiCommands.get(project.id, runId) : store.aiCommands.latestUndoable(project.id);
  if (!run) throw new HttpError(404, "되돌릴 AI 명령이 없습니다.", "no_undo_target");
  if (run.undone) throw new HttpError(409, "이미 되돌린 명령입니다.", "already_undone");

  store.transaction(() => {
    if (run.snapshot.blocks.length > 0) store.blocks.replaceAll(project.id, run.snapshot.blocks);
    store.projects.update(project.id, { palette: run.snapshot.palette });
    if (run.snapshot.templateId) store.projects.update(project.id, { templateId: run.snapshot.templateId });
    store.aiCommands.markUndone(project.id, run.id);
  });

  let changes: CommandChange[] = [];
  try {
    changes = JSON.parse(run.summary) as CommandChange[];
  } catch {
    changes = [];
  }

  return { restored: true, instruction: run.instruction, changes, runId: run.id };
}
