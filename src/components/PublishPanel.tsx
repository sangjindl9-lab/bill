"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import { PUBLISH_CHANNEL_LABEL, type PublishChannel, type PublishConnection, type PublishHistory } from "@/lib/domain/phase23";
import type { ProjectBundle } from "@/lib/domain/types";

interface ChecklistItem {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  notify: (message: string, error?: boolean) => void;
  onBundle: (bundle: ProjectBundle) => void;
}

export default function PublishPanel({ projectId, bundle, notify, onBundle }: Props) {
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [connections, setConnections] = useState<(PublishConnection & { apiKeyMasked?: string | null })[]>([]);
  const [history, setHistory] = useState<PublishHistory[]>([]);
  const [channel, setChannel] = useState<PublishChannel>("naver_smartstore");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{
        checklist: ChecklistItem[];
        connections: (PublishConnection & { apiKeyMasked?: string | null })[];
        history: PublishHistory[];
      }>(`/api/projects/${projectId}/publish`);
      setChecklist(data.checklist);
      setConnections(data.connections);
      setHistory(data.history);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "게시 정보를 불러오지 못했습니다.");
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function publish() {
    setBusy("publish");
    try {
      const result = await apiFetch<{ history: PublishHistory; message: string; historyList: PublishHistory[] }>(
        `/api/projects/${projectId}/publish`,
        { method: "POST", body: JSON.stringify({ channel, mode: "sandbox", acknowledged: true }) },
      );
      setHistory(result.historyList);
      notify(result.message);
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "게시하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function rollback(historyId: string) {
    setBusy(`rollback-${historyId}`);
    try {
      const result = await apiFetch<{ bundle: ProjectBundle }>(
        `/api/projects/${projectId}/publish/${historyId}/rollback`,
        { method: "POST" },
      );
      onBundle(result.bundle);
      await load();
      notify("이전 게시 버전으로 복원했습니다. 상태는 검수 필요가 됩니다.");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "복원하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  const ready = checklist.length > 0 && checklist.every((item) => item.ok);

  return (
    <div className="stack" data-testid="publish-panel">
      <h2 style={{ margin: 0 }}>쇼핑몰 게시</h2>
      <div className="notice notice-warn small">
        실제 쇼핑몰(네이버 스마트스토어·쿠팡) 라이브 API 호출은 <strong>미검증</strong>입니다. 지금은 로컬 샌드박스 어댑터로
        체크리스트 → 게시 → 이력 → 복원 흐름만 실제로 동작합니다.
      </div>

      {error && <div className="notice notice-danger small">{error}</div>}

      <h3>게시 전 체크리스트</h3>
      <div className="stack" data-testid="publish-checklist">
        {checklist.map((item) => (
          <div className="row between" key={item.key}>
            <span>
              {item.ok ? "✅" : "⛔"} {item.label}
            </span>
            <span className="small muted">{item.detail}</span>
          </div>
        ))}
      </div>

      <label className="field">
        <span>채널</span>
        <select value={channel} onChange={(event) => setChannel(event.target.value as PublishChannel)} data-testid="publish-channel">
          {(Object.keys(PUBLISH_CHANNEL_LABEL) as PublishChannel[]).map((id) => {
            const connection = connections.find((item) => item.channel === id);
            return (
              <option key={id} value={id}>
                {PUBLISH_CHANNEL_LABEL[id]} ({connection?.status === "connected" ? "연결됨" : "로컬 샌드박스"})
              </option>
            );
          })}
        </select>
      </label>

      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy !== null || !ready}
          onClick={() => void publish()}
          data-testid="publish-button"
          title={ready ? "로컬 샌드박스로 게시" : "체크리스트를 먼저 해결하세요"}
        >
          {busy === "publish" ? "게시 중…" : "샌드박스로 게시"}
        </button>
        <span className="small muted">승인 상태이며 막는 검수 항목이 없어야 합니다.</span>
      </div>

      <h3>게시 이력</h3>
      {history.length === 0 && <p className="small muted">아직 게시 이력이 없습니다.</p>}
      <div className="stack" data-testid="publish-history">
        {history.map((item) => (
          <div className="output-item" key={item.id}>
            <span>
              v{item.version} · {PUBLISH_CHANNEL_LABEL[item.channel]} · {item.mode === "sandbox" ? "샌드박스" : "라이브"}
              <br />
              <span className="muted small">
                {item.status === "published" ? "게시됨" : item.status === "rolled_back" ? "복원됨" : "실패"} · {formatDate(item.createdAt)}
                {item.message ? ` · ${item.message}` : ""}
              </span>
            </span>
            {item.status === "published" && (
              <button
                type="button"
                className="btn btn-small"
                disabled={busy !== null}
                onClick={() => void rollback(item.id)}
                data-testid={`rollback-${item.version}`}
              >
                이 버전으로 복원
              </button>
            )}
          </div>
        ))}
      </div>

      <p className="small muted">
        현재 프로젝트 상태: {bundle.project.status} · 채널 연결은 <a href="/integrations">연동 관리</a>에서 설정합니다. 실제 게시는
        공식 API 자격증명·테스트 계정이 필요합니다.
      </p>
    </div>
  );
}
