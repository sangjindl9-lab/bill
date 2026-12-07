import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest } from "@/lib/security/errors";
import {
  approveProject,
  createVersion,
  dismissIssue,
  getProjectOrThrow,
  loadBundle,
  submitForReview,
} from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("dismiss"), key: z.string().min(1) }),
  z.object({ action: z.literal("version"), name: z.string().max(80).optional() }),
]);

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    return ok(loadBundle(store, project).review);
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, actionSchema);

    switch (body.action) {
      case "submit":
        submitForReview(store, project);
        break;
      case "approve":
        approveProject(store, project);
        break;
      case "dismiss":
        dismissIssue(store, project, body.key);
        break;
      case "version":
        if (project.status === "draft") throw badRequest("검수를 시작한 뒤 버전을 만들 수 있습니다.");
        createVersion(store, project, body.name ?? "");
        break;
    }

    const updated = getProjectOrThrow(store, id, project.ownerKey);
    return ok({ bundle: loadBundle(store, updated) });
  } catch (error) {
    return fail(error);
  }
}
