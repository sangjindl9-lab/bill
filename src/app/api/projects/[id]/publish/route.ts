import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { publishSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { listPublishConnections, listPublishHistory, publishChecklist, publishProject } from "@/lib/publish/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    return ok({
      checklist: publishChecklist(store, project),
      connections: listPublishConnections(store, project.ownerKey),
      history: listPublishHistory(store, project.id),
      mode: "sandbox",
      liveTested: false,
      note: "게시는 로컬 샌드박스에서만 실제 동작합니다. 공식 쇼핑몰 API 호출은 자격증명이 필요하며 미검증입니다.",
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "publish");
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, publishSchema);
    const result = await publishProject(store, project, actor, body);
    return ok({
      history: result.history,
      message: result.message,
      checklist: publishChecklist(store, getProjectOrThrow(store, id, project.ownerKey)),
      historyList: listPublishHistory(store, project.id),
    }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
