import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { createBlock, validateBlockData } from "@/lib/domain/blocks";
import { BLOCK_TYPES, type AnyBlock } from "@/lib/domain/types";
import { getTemplate } from "@/lib/domain/templates";
import { randomUUID } from "node:crypto";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const addSchema = z.object({
  type: z.enum(BLOCK_TYPES),
  afterBlockId: z.string().optional(),
});

const reorderSchema = z.object({
  order: z.array(z.string()).min(1),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, addSchema);
    const template = getTemplate(project.templateId);
    const existing = store.blocks.list(project.id);

    let order = existing.length;
    if (body.afterBlockId) {
      const index = existing.findIndex((block) => block.id === body.afterBlockId);
      if (index >= 0) order = index + 1;
    }

    const draft = createBlock(body.type, template, order);
    const validated = validateBlockData(body.type, draft.data);
    if (!validated.ok) throw new Error(validated.message);

    const block: AnyBlock = {
      ...draft,
      id: randomUUID(),
      projectId: project.id,
      data: validated.data,
      updatedAt: new Date().toISOString(),
    } as AnyBlock;

    store.blocks.insert(block);

    // 삽입 위치 뒤 블록의 순서를 밀어 준다.
    const reordered = store.blocks.list(project.id).filter((item) => item.id !== block.id);
    reordered.splice(Math.min(order, reordered.length), 0, block);
    reordered.forEach((item, index) => store.blocks.update(project.id, item.id, { orderIndex: index }));

    return ok({ block, bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)) }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, reorderSchema);
    const existing = store.blocks.list(project.id);
    const idSet = new Set(existing.map((block) => block.id));
    if (body.order.length !== existing.length || body.order.some((blockId) => !idSet.has(blockId))) {
      return fail(new Error("블록 순서 목록이 현재 블록과 일치하지 않습니다."));
    }
    body.order.forEach((blockId, index) => store.blocks.update(project.id, blockId, { orderIndex: index }));
    return ok(loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)));
  } catch (error) {
    return fail(error);
  }
}
