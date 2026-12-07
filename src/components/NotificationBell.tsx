"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, formatDate } from "@/lib/client/api";
import type { Notification } from "@/lib/domain/phase23";

export default function NotificationBell() {
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ notifications: Notification[]; unread: number }>("/api/notifications");
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      // 알림은 보조 기능이다. 실패해도 화면을 막지 않는다.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function markRead(id: string) {
    try {
      const data = await apiFetch<{ notifications: Notification[]; unread: number }>("/api/notifications", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      // ignore
    }
  }

  return (
    <div className="notif-wrap">
      <button
        type="button"
        className="btn btn-small btn-ghost notif-button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`알림 ${unread}건`}
        data-testid="notification-bell"
      >
        🔔 {unread > 0 ? <span className="notif-count" data-testid="notification-unread">{unread}</span> : null}
      </button>
      {open && (
        <div className="notif-panel" data-testid="notification-panel">
          <div className="row between">
            <strong>알림</strong>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => void markRead("all")} data-testid="notification-read-all">
              모두 읽음
            </button>
          </div>
          {items.length === 0 && <p className="small muted">새 알림이 없습니다.</p>}
          <div className="stack" data-testid="notification-list">
            {items.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`notif-item ${item.read ? "read" : ""}`}
                onClick={() => void markRead(item.id)}
                data-testid={`notification-${item.kind}`}
              >
                <span>
                  <strong>{item.title}</strong>
                  {!item.read && <span className="dot" aria-label="읽지 않음" />}
                  <br />
                  <span className="muted small">{item.body}</span>
                  <br />
                  <span className="muted small">{formatDate(item.createdAt)}</span>
                </span>
                {item.link && <span className="small">열기</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
