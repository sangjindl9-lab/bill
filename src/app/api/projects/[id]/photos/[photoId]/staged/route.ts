import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { createStagedCut } from "@/lib/services/stagedCutService";
import { stagedCutSchema } from "@/lib/domain/phase23";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string; photoId: string }> }) {
  try {
    const { id, photoId } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "edit");
    const project = getProjectOrThrow(store, id, readOwner(request));
    const photo = store.photos.get(project.id, photoId);
    if (!photo) throw notFound("사진을 찾지 못했습니다.");
    const body = await readJson(request, stagedCutSchema);

    const result = await createStagedCut(store, project, photo, body);
    return ok(result, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

/** 연출 컷 예상 비용 미리보기 (저장하지 않음) */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string; photoId: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const { listBgProviders } = await import("@/lib/photos/background");
    const mode = (request.nextUrl.searchParams.get("mode") ?? "studio_solid") as
      | "remove_bg"
      | "studio_solid"
      | "studio_gradient";
    return ok({
      projectId: project.id,
      providers: listBgProviders(),
      estimated: listBgProviders().map((provider) => ({
        ...provider,
        estimateKrw: provider.external ? provider.estimatedKrw : 0,
        mode,
      })),
      budget: { monthlyBudgetKrw: Number(process.env.NDP_AI_MONTHLY_BUDGET_KRW ?? 0) },
    });
  } catch (error) {
    return fail(error);
  }
}
