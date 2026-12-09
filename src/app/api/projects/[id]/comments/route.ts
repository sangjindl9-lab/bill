import type { NextRequest } from "next/server";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { reviewCommentSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { addReviewComment, reviewHistory } from "@/lib/team/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    return ok(reviewHistory(store, project.id));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "comment");
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, reviewCommentSchema);
    const comment = addReviewComment(store, project, actor, body.body);
    return ok({ comment, ...reviewHistory(store, project.id) }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
