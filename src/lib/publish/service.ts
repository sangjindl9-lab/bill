import { randomUUID } from "node:crypto";
import {
  PUBLISH_CHANNEL_LABEL,
  PUBLISH_CHANNELS,
  type PublishChannel,
  type PublishConnection,
  type PublishHistory,
} from "@/lib/domain/phase23";
import type { Project } from "@/lib/domain/types";
import { createNotification } from "@/lib/notifications/service";
import type { Repositories } from "@/lib/repositories";
import { conflict, notFound, unprocessable } from "@/lib/security/errors";
import { loadBundle } from "@/lib/services/projectService";
import type { Actor } from "@/lib/team/permissions";
import { recordApproval } from "@/lib/team/service";
import { dispatchWebhookEvent } from "@/lib/webhooks/service";

export interface ChecklistItem {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export function publishChecklist(repos: Repositories, project: Project): ChecklistItem[] {
  const bundle = loadBundle(repos, project);
  const approvedSku = bundle.facts.find((fact) => fact.kind === "sku" && fact.status === "approved");
  return [
    {
      key: "approved",
      label: "검수 승인",
      ok: project.status === "approved" || project.status === "downloaded",
      detail: project.status === "approved" || project.status === "downloaded" ? "승인됨" : "검수판에서 승인해야 합니다.",
    },
    {
      key: "blocking",
      label: "막는 검수 항목 없음",
      ok: bundle.review.blockingCount === 0,
      detail: bundle.review.blockingCount === 0 ? "0건" : `${bundle.review.blockingCount}건 남음`,
    },
    {
      key: "photos",
      label: "상품 사진",
      ok: bundle.photos.length > 0,
      detail: `${bundle.photos.length}장`,
    },
    {
      key: "sku",
      label: "승인된 SKU",
      ok: Boolean(approvedSku),
      detail: approvedSku?.value ?? "SKU 승인 필요",
    },
    {
      key: "blocks",
      label: "출력 가능한 블록",
      ok: bundle.blocks.some((block) => block.visible),
      detail: `${bundle.blocks.filter((block) => block.visible).length}개 표시 중`,
    },
  ];
}

export function listPublishConnections(repos: Repositories, ownerKey: string) {
  const stored = repos.publish.listConnections(ownerKey);
  return PUBLISH_CHANNELS.map((channel) => {
    const found = stored.find((connection) => connection.channel === channel);
    return (
      found ?? {
        id: `default-${channel}`,
        ownerKey,
        channel,
        status: "disconnected" as const,
        apiKeyMasked: null,
        extra: {},
        createdAt: "",
        updatedAt: "",
      }
    );
  });
}

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 4) return "••••";
  return `•••• ${trimmed.slice(-4)}`;
}

export function savePublishConnection(
  repos: Repositories,
  ownerKey: string,
  input: { channel: PublishChannel; status: PublishConnection["status"]; apiKey?: string; extra?: Record<string, string> },
): PublishConnection {
  const existing = repos.publish.getConnection(ownerKey, input.channel);
  const apiKeyMasked = input.apiKey?.trim() ? maskKey(input.apiKey) : (existing?.apiKeyMasked ?? null);
  if (input.status === "connected" && !apiKeyMasked) {
    throw unprocessable("연결 상태로 바꾸려면 공식 API 키를 입력해 주세요.");
  }
  const timestamp = new Date().toISOString();
  const connection: PublishConnection = {
    id: existing?.id ?? randomUUID(),
    ownerKey,
    channel: input.channel,
    status: input.status,
    apiKeyMasked,
    extra: input.extra ?? existing?.extra ?? {},
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  repos.publish.upsertConnection(connection);
  return connection;
}

export interface PublishResult {
  history: PublishHistory;
  message: string;
}

export async function publishProject(
  repos: Repositories,
  project: Project,
  actor: Actor,
  input: { channel: PublishChannel; mode: "sandbox" | "live"; acknowledged: true },
): Promise<PublishResult> {
  const checklist = publishChecklist(repos, project);
  const failed = checklist.filter((item) => !item.ok);
  if (failed.length > 0) {
    throw unprocessable(
      `게시 전 체크리스트가 남아 있습니다: ${failed.map((item) => `${item.label}(${item.detail})`).join(", ")}`,
      "publish_checklist_failed",
    );
  }

  if (input.mode === "live") {
    const connection = repos.publish.getConnection(project.ownerKey, input.channel);
    if (!connection || connection.status !== "connected" || !connection.apiKeyMasked) {
      throw conflict(
        `${PUBLISH_CHANNEL_LABEL[input.channel]} 공식 API 자격증명이 연결되지 않았습니다. 실제 게시는 공식 API 승인·테스트 계정이 필요하며 이번 검증에서는 미검증입니다.`,
        "channel_not_connected",
      );
    }
    throw conflict(
      "실제 쇼핑몰 라이브 API 호출은 공식 자격증명이 있어도 이번 검증 범위에서 제외했습니다(미검증). 샌드박스 게시로 흐름을 확인해 주세요.",
      "live_api_unverified",
    );
  }

  const bundle = loadBundle(repos, project);
  const version = repos.publish.listHistory(project.id).length + 1;
  const timestamp = new Date().toISOString();
  const history: PublishHistory = {
    id: randomUUID(),
    projectId: project.id,
    ownerKey: project.ownerKey,
    channel: input.channel,
    mode: "sandbox",
    status: "published",
    version,
    snapshot: { blocks: bundle.blocks, facts: bundle.facts, title: project.title },
    message: `로컬 샌드박스 게시 v${version} — 실제 쇼핑몰에는 전송하지 않았습니다.`,
    createdAt: timestamp,
  };
  repos.publish.insertHistory(history);

  recordApproval(repos, project, project.ownerKey, actor, "publish", `${PUBLISH_CHANNEL_LABEL[input.channel]} 샌드박스 게시 v${version}`);
  createNotification(repos, {
    ownerKey: project.ownerKey,
    projectId: project.id,
    kind: "publish",
    title: "게시(샌드박스) 완료",
    body: `${project.title} · ${PUBLISH_CHANNEL_LABEL[input.channel]} v${version}. 실제 쇼핑몰 전송은 하지 않았습니다.`,
    link: `/projects/${project.id}`,
  });
  void dispatchWebhookEvent(repos, project.ownerKey, "publish.completed", {
    projectId: project.id,
    channel: input.channel,
    mode: "sandbox",
    version,
  });

  return { history, message: history.message ?? "게시했습니다." };
}

export function rollbackPublish(
  repos: Repositories,
  project: Project,
  actor: Actor,
  historyId: string,
): PublishHistory {
  const history = repos.publish.getHistory(historyId);
  if (!history || history.projectId !== project.id) throw notFound("게시 이력을 찾지 못했습니다.");
  if (history.status !== "published") throw conflict("복원할 수 있는 게시 이력이 아닙니다.");

  repos.transaction(() => {
    for (const fact of repos.facts.list(project.id)) repos.facts.remove(project.id, fact.id);
    for (const fact of history.snapshot.facts) repos.facts.insert({ ...fact, projectId: project.id });
    repos.blocks.replaceAll(project.id, history.snapshot.blocks);
    repos.projects.update(project.id, { title: history.snapshot.title, status: "needs_review" });
  });
  repos.publish.updateHistory(history.id, { status: "rolled_back", message: "이전 게시 버전으로 복원했습니다." });

  recordApproval(repos, project, project.ownerKey, actor, "rollback", `게시 v${history.version} 으로 복원`);
  createNotification(repos, {
    ownerKey: project.ownerKey,
    projectId: project.id,
    kind: "publish",
    title: "게시 버전 복원",
    body: `${project.title} · v${history.version} 내용으로 되돌렸습니다. 상태는 검수 필요가 됩니다.`,
    link: `/projects/${project.id}`,
  });
  void dispatchWebhookEvent(repos, project.ownerKey, "publish.rolled_back", {
    projectId: project.id,
    channel: history.channel,
    version: history.version,
  });

  return repos.publish.getHistory(history.id)!;
}

export function listPublishHistory(repos: Repositories, projectId: string) {
  return repos.publish.listHistory(projectId);
}
