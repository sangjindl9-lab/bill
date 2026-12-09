import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getStorage } from "@/lib/storage";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  channelPresetId: z.enum(["naver_smartstore", "coupang", "custom"]).optional(),
  brandKitId: z.string().nullable().optional(),
});

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    return ok(loadBundle(store, project));
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, patchSchema);
    store.projects.update(project.id, body);
    const updated = getProjectOrThrow(store, id, project.ownerKey);
    return ok(loadBundle(store, updated));
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    store.projects.remove(project.id);
    await getStorage().removeProject(project.id);
    return ok({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
