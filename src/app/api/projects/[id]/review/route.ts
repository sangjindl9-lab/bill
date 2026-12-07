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
  rejectProject,
  submitForReview,
} from "@/lib/services/projectService";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { addReviewComment, recordApproval, reviewHistory } from "@/lib/team/service";
import { createNotification } from "@/lib/notifications/service";
import { dispatchWebhookEvent } from "@/lib/webhooks/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("approve"), comment: z.string().max(1000).optional() }),
  z.object({ action: z.literal("reject"), comment: z.string().min(5).max(1000) }),
  z.object({ action: z.literal("dismiss"), key: z.string().min(1) }),
  z.object({ action: z.literal("version"), name: z.string().max(80).optional() }),
]);

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const bundle = loadBundle(store, project);
    const history = reviewHistory(store, project.id);
    return ok({ ...bundle.review, comments: history.comments, logs: history.logs, actor: readActor(request) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const actor = readActor(request);
    const body = await readJson(request, actionSchema);

    switch (body.action) {
      case "submit": {
        requirePermission(actor, "request_review");
        submitForReview(store, project);
        recordApproval(store, project, project.ownerKey, actor, "submit", "검수를 요청했습니다.");
        addReviewComment(store, project, actor, "검수를 요청했습니다.");
        createNotification(store, {
          ownerKey: project.ownerKey,
          projectId: project.id,
          kind: "review_request",
          title: "검수 요청",
          body: `${project.title} — ${actor.name} 님이 검수를 요청했습니다.`,
          link: `/projects/${project.id}`,
        });
        void dispatchWebhookEvent(store, project.ownerKey, "review.requested", {
          projectId: project.id,
          title: project.title,
          actor: actor.name,
        });
        break;
      }
      case "approve": {
        requirePermission(actor, "approve");
        approveProject(store, project);
        if (body.comment?.trim()) addReviewComment(store, project, actor, body.comment.trim());
        recordApproval(store, project, project.ownerKey, actor, "approve", body.comment?.trim() ?? null);
        createNotification(store, {
          ownerKey: project.ownerKey,
          projectId: project.id,
          kind: "approved",
          title: "검수 승인",
          body: `${project.title} — ${actor.name} 님이 승인했습니다.`,
          link: `/projects/${project.id}`,
        });
        void dispatchWebhookEvent(store, project.ownerKey, "review.approved", {
          projectId: project.id,
          title: project.title,
          actor: actor.name,
        });
        break;
      }
      case "reject": {
        requirePermission(actor, "reject");
        if (!body.comment.trim()) throw badRequest("반려 사유를 입력해 주세요.");
        rejectProject(store, project);
        addReviewComment(store, project, actor, body.comment.trim());
        recordApproval(store, project, project.ownerKey, actor, "reject", body.comment.trim());
        createNotification(store, {
          ownerKey: project.ownerKey,
          projectId: project.id,
          kind: "rejected",
          title: "검수 반려",
          body: `${project.title} — ${actor.name}: ${body.comment.trim()}`,
          link: `/projects/${project.id}`,
        });
        void dispatchWebhookEvent(store, project.ownerKey, "review.rejected", {
          projectId: project.id,
          title: project.title,
          actor: actor.name,
          comment: body.comment.trim(),
        });
        break;
      }
      case "dismiss": {
        requirePermission(actor, "approve");
        dismissIssue(store, project, body.key);
        break;
      }
      case "version": {
        requirePermission(actor, "request_review");
        if (project.status === "draft") throw badRequest("검수를 시작한 뒤 버전을 만들 수 있습니다.");
        createVersion(store, project, body.name ?? "");
        break;
      }
    }

    const updated = getProjectOrThrow(store, id, project.ownerKey);
    const history = reviewHistory(store, project.id);
    return ok({ bundle: loadBundle(store, updated), comments: history.comments, logs: history.logs });
  } catch (error) {
    return fail(error);
  }
}
