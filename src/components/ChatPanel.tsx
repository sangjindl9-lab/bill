"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { BLOCK_LABEL, type ProjectBundle } from "@/lib/domain/types";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  selectedBlockId: string | null;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
}

export interface CommandChange {
  kind: "copy" | "theme" | "style" | "layout";
  blockId: string | null;
  label: string;
  detail: string;
}

interface CommandResponse {
  runId: string;
  instruction: string;
  message: string;
  changes: CommandChange[];
  skipped: string[];
  provider: string;
  model: string;
  costKrw: number;
  createdAt: string;
  credit?: string;
  suggestions?: { id: string; name: string; description: string }[];
  bundle: ProjectBundle;
}

interface HistoryItem {
  id: string;
  instruction: string;
  message: string;
  changes: CommandChange[];
  provider: string;
  undone: boolean;
  createdAt: string;
}

const CHIPS: { label: string; command: string }[] = [
  { label: "고급 다크톤 + 골드 포인트", command: "전체 색감을 고급스러운 다크 네이비와 골드 포인트로 바꿔줘" },
  { label: "따뜻한 아이보리 + 깔끔한 문구", command: "전체 색감을 따뜻한 아이보리로 바꾸고 문구를 깔끔하게 다듬어줘" },
  { label: "제목 키우고 여백 넉넉하게", command: "후킹 제목을 크게 하고 전체 여백을 넉넉하게 해줘" },
  { label: "문장 전체 짧게", command: "문장 전체 짧게" },
  { label: "사용법을 스펙표 위로", command: "사용법 섹션을 스펙표 위로 올려줘" },
  { label: "FAQ 숨기기", command: "FAQ 섹션을 숨겨줘" },
  { label: "패션잡화 템플릿으로", command: "패션잡화 템플릿으로 전체 디자인을 바꿔줘" },
  { label: "다른 템플릿으로", command: "다른 템플릿으로 변경해줘" },
];

const KIND_LABEL: Record<CommandChange["kind"], string> = {
  copy: "문구",
  theme: "색감",
  style: "스타일",
  layout: "배치",
};

export default function ChatPanel({ projectId, bundle, selectedBlockId, onBundle, notify }: Props) {
  // 통합 명령이 기본이다 — 특정 섹션을 고르면 그 섹션으로만 범위를 좁힌다.
  const [target, setTarget] = useState<string>("all");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [last, setLast] = useState<CommandResponse | null>(null);
  const [log, setLog] = useState<{ text: string; changes: CommandChange[] }[]>([]);
  // 결과·안내는 패널 아래쪽에 생기므로, 실행이 끝나면 그 자리로 스크롤해 준다.
  const resultRef = useRef<HTMLDivElement | null>(null);
  const noopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!last && !errorText) return;
    const target = noopRef.current ?? resultRef.current;
    target?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [last, errorText]);

  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [busy]);

  const palette = bundle.project.palette ?? null;
  const providerText = useMemo(() => {
    if (!last) return "";
    if (last.provider === "local_rule_parser") return "로컬 규칙(비용 0원)";
    return `AI ${last.provider.replace("chain_", "")}`;
  }, [last]);

  async function run(text: string) {
    const clean = text.trim();
    if (clean.length < 2 || busy) return;
    setBusy(true);
    setErrorText(null);
    setInstruction(clean);
    try {
      const response = await apiFetch<CommandResponse>(`/api/projects/${projectId}/ai-command`, {
        method: "POST",
        body: JSON.stringify({ instruction: clean, targetBlockId: target === "all" ? null : target }),
      });
      onBundle(response.bundle);
      setLast(response);
      setLog((items) => [{ text: `“${clean}” → ${response.message}`, changes: response.changes }, ...items].slice(0, 6));
      if (response.changes.length === 0) {
        setErrorText(response.message);
      }
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "AI 명령을 실행하지 못했습니다.";
      setErrorText(message);
      notify(message, true);
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    setBusy(true);
    try {
      const response = await apiFetch<{ bundle: ProjectBundle; changes: CommandChange[] }>(
        `/api/projects/${projectId}/ai-command`,
        { method: "DELETE", body: JSON.stringify({ runId: last?.runId ?? null }) },
      );
      onBundle(response.bundle);
      setLog((items) => [{ text: "직전 AI 명령을 되돌렸습니다.", changes: [] }, ...items].slice(0, 6));
      setLast(null);
      notify("직전 AI 명령을 되돌렸습니다. 문구·색상·배치가 모두 복구됐습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "되돌리지 못했습니다.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="chat-panel">
      <h2 style={{ margin: 0 }}>AI 명령</h2>
      <p className="small muted" style={{ margin: 0 }}>
        하고 싶은 것을 한 줄로 말하면 <strong>문구·색상·스타일·배치</strong>를 한 번에 고칩니다. 예: “전체 색감을 다크
        네이비와 골드로 바꾸고, 후킹 제목은 크게 가운데 정렬해줘”. Gemini → OpenAI 순으로 시도하고, 키가 없으면 로컬
        규칙으로 처리합니다. <strong>AI 명령은 크레딧 0</strong>입니다.
      </p>

      <div className="row between">
        <label className="field" style={{ flex: 1, margin: 0 }}>
          <span>명령 범위</span>
          <select value={target} onChange={(event) => setTarget(event.target.value)} data-testid="chat-target">
            <option value="all">전체 (한 명령에 여러 섹션)</option>
            {bundle.blocks.map((block) => (
              <option value={block.id} key={block.id}>
                {BLOCK_LABEL[block.type]}
              </option>
            ))}
          </select>
        </label>
        {selectedBlockId && target !== selectedBlockId && (
          <button
            type="button"
            className="btn btn-small"
            onClick={() => setTarget(selectedBlockId)}
            data-testid="chat-target-selected"
            title="지금 편집 중인 섹션으로만 명령을 적용합니다"
          >
            선택 섹션만
          </button>
        )}
      </div>

      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {CHIPS.map((chip) => (
          <button
            type="button"
            className="chip chip-draft"
            key={chip.label}
            onClick={() => void run(chip.command)}
            disabled={busy}
            data-testid={`chat-chip-${chip.label}`}
            title={chip.command}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="row" style={{ alignItems: "flex-start", gap: 8 }}>
        <textarea
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void run(instruction);
          }}
          placeholder="예: 사용법 섹션을 스펙표 위로 올리고 FAQ는 숨겨줘 / 다른 템플릿으로 바꿔줘"
          rows={2}
          style={{ flex: 1, minWidth: 0 }}
          data-testid="chat-input"
          disabled={busy}
        />
        <div className="stack" style={{ gap: 4, alignItems: "stretch" }}>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => void run(instruction)}
            disabled={busy || instruction.trim().length < 2}
            data-testid="chat-run"
            aria-busy={busy}
          >
            {busy ? `적용 중… ${elapsed}초` : "명령 실행"}
          </button>
          <span className="small muted" style={{ textAlign: "center" }} data-testid="chat-credit-badge">
            0크레딧
          </span>
        </div>
      </div>

      {busy && (
        <div className="notice notice-info small" data-testid="chat-progress">
          명령을 적용하는 중입니다({elapsed}초). 문구·색감·배치를 고치고 있어요. 이미지는 만들지 않으므로{" "}
          <strong>크레딧은 쓰지 않습니다</strong>.
        </div>
      )}

      {errorText && !busy && (
        <div className="notice notice-warn small" data-testid="chat-noop" role="status" ref={noopRef}>
          {errorText}
          {last?.suggestions?.length ? " 아래 템플릿 후보를 눌러 보세요." : ""}
        </div>
      )}

      {last && !busy && (
        <div className="stack" data-testid="chat-result" style={{ gap: 8 }} ref={resultRef}>
          <div className="notice notice-info small">
            <strong>적용 완료</strong> · 변경 {last.changes.length}곳
            <div style={{ marginTop: 4 }}>{last.message}</div>
          </div>
          {last.changes.length > 0 && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }} data-testid="chat-change-list">
              {last.changes.slice(0, 8).map((change, index) => (
                <li key={`${change.kind}-${change.blockId ?? "all"}-${index}`}>
                  <strong style={{ color: "#2563eb" }}>{KIND_LABEL[change.kind]}</strong> · {change.label} — {change.detail}
                </li>
              ))}
            </ul>
          )}
          <div className="small muted" data-testid="chat-credit-summary">
            {last.credit ?? "이번 작업: 크레딧 0 (이미지 생성 없음)"} · {providerText}
          </div>
          {last.suggestions && last.suggestions.length > 0 && (
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }} data-testid="chat-suggestions">
              <span className="small muted">템플릿 후보</span>
              {last.suggestions.map((suggestion) => (
                <button
                  type="button"
                  key={suggestion.id}
                  className="chip chip-draft"
                  disabled={busy}
                  onClick={() => void run(`${suggestion.name} 템플릿으로 전체 디자인을 바꿔줘`)}
                  title={suggestion.description}
                  data-testid={`chat-template-${suggestion.id}`}
                >
                  {suggestion.name}
                </button>
              ))}
            </div>
          )}
          {last.changes.length > 0 && (
            <button type="button" className="btn btn-small" onClick={() => void undo()} disabled={busy} data-testid="chat-undo">
              직전 명령 되돌리기
            </button>
          )}
        </div>
      )}

      {palette && (
        <div className="row small" style={{ gap: 6, flexWrap: "wrap" }} data-testid="chat-palette">
          <span className="muted">현재 색감</span>
          {(["primary", "accent", "background", "text"] as const).map((key) => (
            <span className="row" key={key} style={{ gap: 4 }}>
              <span
                aria-hidden
                style={{
                  display: "inline-block",
                  width: 14,
                  height: 14,
                  borderRadius: 3,
                  border: "1px solid rgba(0,0,0,0.16)",
                  background: palette[key],
                }}
              />
              <span className="muted">{palette[key]}</span>
            </span>
          ))}
        </div>
      )}

      {log.length > 0 && (
        <div className="stack small" data-testid="chat-log">
          <strong>최근 명령</strong>
          {log.map((line, index) => (
            <div className="muted" key={`${line.text}-${index}`}>
              · {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export type { HistoryItem };
