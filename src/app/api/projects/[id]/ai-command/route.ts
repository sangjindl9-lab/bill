import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { runCommand, undoCommand } from "@/lib/ai/commandEditor";
import type { CommandChange } from "@/lib/ai/commandPlan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  instruction: z.string().min(2).max(600),
  targetBlockId: z.string().max(80).nullable().optional(),
  idempotencyKey: z.string().min(6).max(120).optional(),
});

const undoSchema = z.object({
  runId: z.string().max(80).nullable().optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    const body = await readJson(request, schema);

    const result = await runCommand(
      store,
      project,
      store.blocks.list(project.id),
      store.facts.list(project.id),
      body.instruction,
      body.targetBlockId ?? null,
    );

    return ok({
      ...result,
      bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
    });
  } catch (error) {
    return fail(error);
  }
}

/** 직전(또는 지정한) AI 명령을 통째로 되돌린다 — 문구·색상·스타일·배치 모두. */
export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    const body = await readJson(request, undoSchema).catch(() => ({ runId: null }));
    const result = undoCommand(store, project, body.runId ?? null);
    return ok({
      ...result,
      bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
    });
  } catch (error) {
    return fail(error);
  }
}

interface CommandHistoryItem {
  id: string;
  instruction: string;
  message: string;
  changes: CommandChange[];
  provider: string;
  undone: boolean;
  createdAt: string;
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    const items: CommandHistoryItem[] = store.aiCommands.list(project.id, 12).map((run) => {
      let changes: CommandChange[] = [];
      try {
        changes = JSON.parse(run.summary) as CommandChange[];
      } catch {
        changes = [];
      }
      return {
        id: run.id,
        instruction: run.instruction,
        message: changes.map((change) => `${change.label} ${change.detail}`).join(" · "),
        changes,
        provider: run.provider,
        undone: run.undone,
        createdAt: run.createdAt,
      };
    });
    return ok({ items });
  } catch (error) {
    return fail(error);
  }
}
