"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import {
  PUBLISH_CHANNEL_LABEL,
  WEBHOOK_EVENTS,
  type PublishChannel,
  type PublishConnection,
  type Webhook,
  type WebhookDelivery,
  type WebhookEvent,
} from "@/lib/domain/phase23";

type WebhookRow = Webhook & { secretMasked: string; deliveries: WebhookDelivery[] };

const EVENT_LABEL: Record<WebhookEvent, string> = {
  "review.requested": "검수 요청",
  "review.approved": "검수 승인",
  "review.rejected": "검수 반려",
  "batch.completed": "일괄 제작 완료",
  "publish.completed": "게시 완료",
  "publish.rolled_back": "게시 복원",
};

export default function IntegrationsPage() {
  const [connections, setConnections] = useState<PublishConnection[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(["review.approved"]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [connectionData, webhookData] = await Promise.all([
        apiFetch<{ connections: PublishConnection[] }>("/api/integrations/connections"),
        apiFetch<{ webhooks: WebhookRow[] }>("/api/integrations/webhooks"),
      ]);
      setConnections(connectionData.connections);
      setWebhooks(webhookData.webhooks);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "연동 정보를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveConnection(channel: PublishChannel, status: PublishConnection["status"]) {
    setBusy(`connection-${channel}`);
    setError(null);
    try {
      await apiFetch("/api/integrations/connections", {
        method: "POST",
        body: JSON.stringify({ channel, status, apiKey: keys[channel] || undefined }),
      });
      setKeys((current) => ({ ...current, [channel]: "" }));
      setNotice(`${PUBLISH_CHANNEL_LABEL[channel]} 연결 설정을 저장했습니다. (라이브 API 호출은 미검증)`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "연결 설정을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function createWebhook() {
    setBusy("webhook-create");
    setError(null);
    setCreatedSecret(null);
    try {
      const data = await apiFetch<{ webhook: Webhook & { secretMasked: string } }>("/api/integrations/webhooks", {
        method: "POST",
        body: JSON.stringify({ url, events }),
      });
      setCreatedSecret(data.webhook.secret);
      setUrl("");
      await load();
      setNotice("웹훅을 등록했습니다. 내부 IP·localhost 는 SSRF 방어로 차단됩니다.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "웹훅을 등록하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function testWebhook(id: string) {
    setBusy(`test-${id}`);
    try {
      const data = await apiFetch<{ delivery: WebhookDelivery }>(`/api/integrations/webhooks/${id}/test`, { method: "POST" });
      setNotice(`테스트 전송: ${data.delivery.status}${data.delivery.error ? ` (${data.delivery.error})` : ""}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "테스트 전송에 실패했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function removeWebhook(id: string) {
    setBusy(`delete-${id}`);
    try {
      await apiFetch(`/api/integrations/webhooks/${id}`, { method: "DELETE" });
      await load();
      setNotice("웹훅을 삭제했습니다.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "웹훅을 삭제하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" data-testid="integrations-page">
      <div className="page-head">
        <div>
          <h1>알림 · 웹훅 · 연동</h1>
          <p className="muted">
            검수·게시·일괄 제작 결과를 인앱 알림으로 남기고, 외부 시스템에는 서명된 웹훅으로 보냅니다. 쇼핑몰 연결은 자격증명을
            마스킹해 보관하며 실제 라이브 API 는 미검증입니다.
          </p>
        </div>
      </div>

      {error && <div className="notice notice-danger" data-testid="integrations-error">{error}</div>}
      {notice && <div className="notice notice-ok" data-testid="integrations-notice">{notice}</div>}
      {createdSecret && (
        <div className="notice notice-warn">
          웹훅 Secret(한 번만 표시): <code data-testid="webhook-secret">{createdSecret}</code>
        </div>
      )}

      <section className="card stack">
        <h2 style={{ margin: 0 }}>쇼핑몰 연결 (자격증명 설정)</h2>
        {connections.map((connection) => (
          <div className="card stack" key={connection.channel} data-testid={`connection-${connection.channel}`}>
            <div className="row between">
              <strong>{PUBLISH_CHANNEL_LABEL[connection.channel]}</strong>
              <span className={`chip ${connection.status === "connected" ? "chip-approved" : "chip-draft"}`}>
                {connection.status === "connected" ? "연결됨(라이브 미검증)" : connection.status === "sandbox" ? "샌드박스" : "미연결"}
              </span>
            </div>
            <label className="field">
              <span>공식 API 키 {connection.apiKeyMasked ? `(저장됨: ${connection.apiKeyMasked})` : ""}</span>
              <input
                type="password"
                placeholder="API 키는 마지막 4자리만 마스킹해 보관합니다"
                value={keys[connection.channel] ?? ""}
                onChange={(event) => setKeys((current) => ({ ...current, [connection.channel]: event.target.value }))}
                data-testid={`api-key-${connection.channel}`}
              />
            </label>
            <div className="row">
              <button
                type="button"
                className="btn btn-small"
                disabled={busy !== null}
                onClick={() => void saveConnection(connection.channel, "sandbox")}
                data-testid={`sandbox-${connection.channel}`}
              >
                샌드박스로 사용
              </button>
              <button
                type="button"
                className="btn btn-small"
                disabled={busy !== null}
                onClick={() => void saveConnection(connection.channel, "connected")}
                data-testid={`connect-${connection.channel}`}
              >
                키 저장하고 연결 표시
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                disabled={busy !== null}
                onClick={() => void saveConnection(connection.channel, "disconnected")}
              >
                연결 해제
              </button>
            </div>
          </div>
        ))}
        <p className="small muted">
          실제 네이버 커머스·쿠팡 윙 API 호출은 공식 API 승인·테스트 계정이 필요합니다. 이번 검증에서는 호출하지 않았습니다.
        </p>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>웹훅 등록</h2>
        <label className="field">
          <span>받을 주소 (https)</span>
          <input
            type="url"
            placeholder="https://example.com/hooks/nuguna"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            data-testid="webhook-url"
          />
        </label>
        <div className="stack">
          <span className="small muted">이벤트 선택</span>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {WEBHOOK_EVENTS.map((event) => (
              <label className="checkbox" key={event}>
                <input
                  type="checkbox"
                  checked={events.includes(event)}
                  onChange={(changeEvent) =>
                    setEvents((current) =>
                      changeEvent.target.checked ? [...current, event] : current.filter((item) => item !== event),
                    )
                  }
                  data-testid={`webhook-event-${event}`}
                />
                {EVENT_LABEL[event]}
              </label>
            ))}
          </div>
        </div>
        <div className="row">
          <button type="button" className="btn btn-primary" disabled={busy !== null || !url || events.length === 0} onClick={() => void createWebhook()} data-testid="webhook-create">
            웹훅 등록
          </button>
          <span className="small muted">서명: HMAC-SHA256 · 내부 IP/localhost 차단 · 분당 10회 제한</span>
        </div>

        <div className="stack" data-testid="webhook-list">
          {webhooks.length === 0 && <p className="small muted">등록된 웹훅이 없습니다.</p>}
          {webhooks.map((webhook) => (
            <div className="card stack" key={webhook.id}>
              <div className="row between">
                <span>
                  <strong>{webhook.url}</strong>
                  <br />
                  <span className="muted small">
                    Secret {webhook.secretMasked} · {webhook.events.map((event) => EVENT_LABEL[event]).join(", ")}
                  </span>
                </span>
                <div className="row">
                  <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void testWebhook(webhook.id)} data-testid={`webhook-test-${webhook.id}`}>
                    테스트 전송
                  </button>
                  <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void removeWebhook(webhook.id)}>
                    삭제
                  </button>
                </div>
              </div>
              <div className="stack">
                {webhook.deliveries.length === 0 && <span className="small muted">전송 이력 없음</span>}
                {webhook.deliveries.map((delivery) => (
                  <div className="row between small" key={delivery.id}>
                    <span>
                      <span className={`chip ${delivery.status === "succeeded" ? "chip-approved" : delivery.status === "failed" ? "chip-block" : "chip-warn"}`}>
                        {delivery.status}
                      </span>{" "}
                      {delivery.event} {delivery.statusCode ? `· HTTP ${delivery.statusCode}` : ""} {delivery.error ? `· ${delivery.error}` : ""}
                    </span>
                    <span className="muted">{formatDate(delivery.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>인앱 알림</h2>
        <p className="small muted">
          화면 위 종 모양(🔔)에서 검수 요청·승인/반려·일괄 완료·게시 결과를 확인하고 읽음 처리할 수 있습니다. 알림은 같은 워크스페이스의
          모든 팀 역할에 표시됩니다.
        </p>
      </section>
    </div>
  );
}
