import { randomUUID } from "node:crypto";
import type { Notification, NotificationKind } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";

export interface NotificationInput {
  ownerKey: string;
  projectId: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string | null;
}

/** 인앱 알림 — 검수 요청·승인/반려·일괄 완료·게시 결과를 한 곳에 남긴다. */
export function createNotification(repos: Repositories, input: NotificationInput): Notification {
  const notification: Notification = {
    id: randomUUID(),
    ownerKey: input.ownerKey,
    projectId: input.projectId,
    kind: input.kind,
    title: input.title,
    body: input.body,
    link: input.link ?? null,
    read: false,
    createdAt: new Date().toISOString(),
  };
  repos.notifications.insert(notification);
  return notification;
}

export function listNotifications(repos: Repositories, ownerKey: string) {
  return {
    notifications: repos.notifications.list(ownerKey, 50),
    unread: repos.notifications.unreadCount(ownerKey),
  };
}

export function markNotificationRead(repos: Repositories, ownerKey: string, id: string | "all") {
  if (id === "all") repos.notifications.markAllRead(ownerKey);
  else repos.notifications.markRead(ownerKey, id);
  return listNotifications(repos, ownerKey);
}
