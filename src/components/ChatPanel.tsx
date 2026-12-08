"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { BLOCK_LABEL, type ProjectBundle } from "@/lib/domain/types";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  selectedBlockId: string | null;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
}

interface ChatChange {
  blockId: string;
  type: string;
  label: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

const CHIPS = ["더 자극적으로", "문장 짧게", "고급스러운 톤으로", "친근하게", "전체 톤 통일"];

export default function ChatPanel({ projectId, bundle, selectedBlockId, onBundle, notify }: Props) {
  const [target, setTarget] = useState<string>(selectedBlockId ?? "all");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ changes: ChatChange[]; message: string; provider: string } | null>(null);
  const [log, setLog] = useState<string[]>([]);

  async function run(text: string) {
    const clean = text.trim();
    if (clean.length < 2 || busy) return;
    setBusy(true);
    try {
      const response = await apiFetch<{
        message: string;
        changes: ChatChange[];
        provider: string;
        model: string;
        bundle: ProjectBundle;
      }>(`/api/projects/${projectId}/ai-chat`, {
        method: "POST",
        body: JSON.stringify({ instruction: clean, targetBlockId: target === "all" ? null : target }),
      });
      onBundle(response.bundle);
      setLast({ changes: response.changes, message: response.message, provider: response.provider });
      setLog((items) => [`“${clean}” → ${response.message}`, ...items].slice(0, 6));
      setInstruction("");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "AI 수정에 실패했습니다.", true);
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!last || last.changes.length === 0) return;
    setBusy(true);
    try {
      for (const change of last.changes) {
        await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/blocks/${change.blockId}`, {
          method: "PATCH",
          body: JSON.stringify({ data: change.before }),
        });
      }
      const refreshed = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`);
      onBundle(refreshed);
      setLog((items) => ["직전 AI 수정을 되돌렸습니다.", ...items].slice(0, 6));
      setLast(null);
      notify("직전 AI 수정을 되돌렸습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "되돌리지 못했습니다.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="chat-panel">
      <h2 style={{ margin: 0 }}>AI 채팅 수정</h2>
      <p className="small muted" style={{ margin: 0 }}>
        고치고 싶은 섹션을 고르고 말하듯이 적으면 그 부분만 바로 고칩니다. Gemini → OpenAI 순으로 시도하고, 키가 없으면
        로컬 문장 편집기로 처리합니다. <strong>카피 수정은 크레딧 0</strong>입니다.
      </p>

      <label className="field">
        <span>고칠 곳</span>
        <select value={target} onChange={(event) => setTarget(event.target.value)} data-testid="chat-target">
          <option value="all">전체 섹션</option>
          {bundle.blocks.map((block) => (
            <option value={block.id} key={block.id}>
              {BLOCK_LABEL[block.type]}
            </option>
          ))}
        </select>
      </label>

      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {CHIPS.map((chip) => (
          <button type="button" className="chip chip-draft" key={chip} onClick={() => void run(chip)} disabled={busy} data-testid={`chat-chip-${chip}`}>
            {chip}
          </button>
        ))}
      </div>

      <div className="row">
        <input
          type="text"
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void run(instruction);
          }}
          placeholder="예: 헤드라인을 더 강렬하게 바꿔줘"
          style={{ flex: 1 }}
          data-testid="chat-input"
        />
        <button type="button" className="btn btn-primary btn-small" onClick={() => void run(instruction)} disabled={busy || instruction.trim().length < 2} data-testid="chat-run">
          {busy ? "고치는 중…" : "고치기"}
        </button>
      </div>

      {last && (
        <div className="stack" data-testid="chat-result">
          <div className="notice notice-info small">{last.message}</div>
          <div className="small muted">
            {last.changes.length}개 섹션 · {last.provider === "local_copy_editor" ? "로컬 문장 편집(비용 0원)" : `AI ${last.provider}`}
          </div>
          <button type="button" className="btn btn-small" onClick={() => void undo()} disabled={busy} data-testid="chat-undo">
            직전 수정 되돌리기
          </button>
        </div>
      )}

      {log.length > 0 && (
        <div className="stack small" data-testid="chat-log">
          <strong>최근 요청</strong>
          {log.map((line, index) => (
            <div className="muted" key={`${line}-${index}`}>
              · {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
