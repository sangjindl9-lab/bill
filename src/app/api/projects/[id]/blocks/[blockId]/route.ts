import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { validateBlockData } from "@/lib/domain/blocks";
import { blockPatchSchema, type AnyBlock } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest, notFound } from "@/lib/security/errors";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; blockId: string }> },
) {
  try {
    const { id, blockId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const block = store.blocks.get(project.id, blockId);
    if (!block) throw notFound("블록을 찾지 못했습니다.");

    const body = await readJson(request, blockPatchSchema);
    const patch: Parameters<typeof store.blocks.update>[2] = {};

    if (body.data !== undefined) {
      // 일부 키만 보내도 저장되도록 기존 값 위에 덮어써서 검사한다.
      const merged = { ...(block.data as Record<string, unknown>), ...(body.data as Record<string, unknown>) };
      const validated = validateBlockData(block.type, merged);
      if (!validated.ok) throw badRequest(`블록 내용이 형식에 맞지 않습니다. ${validated.message}`);
      patch.data = validated.data;
    }
    if (body.style !== undefined) {
      patch.style = { ...block.style, ...body.style };
    }
    if (body.visible !== undefined) patch.visible = body.visible;
    if (body.orderIndex !== undefined) patch.orderIndex = body.orderIndex;

    // 내용을 고치면 이전 승인은 효력이 없다 → 다시 검수 필요 상태로.
    if ((body.data !== undefined || body.style !== undefined) && (project.status === "approved" || project.status === "downloaded")) {
      store.projects.update(project.id, { status: "needs_review" });
    }

    store.blocks.update(project.id, blockId, patch);
    const updated = store.blocks.get(project.id, blockId) as AnyBlock;
    return ok({ block: updated, bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)) });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; blockId: string }> },
) {
  try {
    const { id, blockId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const block = store.blocks.get(project.id, blockId);
    if (!block) throw notFound("블록을 찾지 못했습니다.");
    store.blocks.remove(project.id, blockId);
    store.blocks.list(project.id).forEach((item, index) => {
      store.blocks.update(project.id, item.id, { orderIndex: index });
    });
    return ok(loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)));
  } catch (error) {
    return fail(error);
  }
}
