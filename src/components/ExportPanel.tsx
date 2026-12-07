"use client";

import { useState } from "react";
import { ApiError, apiFetch, formatBytes, formatDate } from "@/lib/client/api";
import type { ProjectBundle } from "@/lib/domain/types";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  busy: string | null;
  setBusy: (value: string | null) => void;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
}

interface OutputResponse {
  output: {
    id: string;
    kind: string;
    filename: string;
    bytes: number;
    projectVersion: number;
    createdAt: string;
    downloadUrl: string;
  };
}

function triggerDownload(url: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

const EXPORTS: { kind: string; label: string; description: string; testid: string }[] = [
  { kind: "jpg", label: "세로 JPG 한 장", description: "페이지 전체를 세로 이미지로 저장합니다.", testid: "export-jpg" },
  { kind: "png", label: "세로 PNG 한 장", description: "글자 경계가 선명한 PNG 로 저장합니다.", testid: "export-png" },
  { kind: "split_zip", label: "분할 ZIP", description: "블록 경계에서만 나눠 순서 번호를 붙입니다.", testid: "export-split" },
  { kind: "sections_zip", label: "섹션 이미지 ZIP", description: "블록별 이미지를 따로 저장합니다.", testid: "export-sections" },
  { kind: "html_zip", label: "HTML + 이미지 ZIP", description: "인터넷 없이 열리는 HTML 묶음입니다.", testid: "export-html" },
  { kind: "project_json", label: "프로젝트 JSON", description: "사실·블록·채널 정보를 다시 불러올 수 있게 저장합니다.", testid: "export-json" },
];

export default function ExportPanel({ projectId, bundle, busy, setBusy, onBundle, notify }: Props) {
  const [draft, setDraft] = useState(bundle.project.status !== "approved" && bundle.project.status !== "downloaded");
  const [maxHeight, setMaxHeight] = useState(bundle.channel.maxHeight ?? 5000);

  async function runExport(kind: string) {
    setBusy(`export-${kind}`);
    try {
      const response = await apiFetch<OutputResponse>(`/api/projects/${projectId}/export`, {
        method: "POST",
        body: JSON.stringify({
          kind,
          draft,
          maxHeight: kind === "split_zip" ? maxHeight : undefined,
        }),
      });
      triggerDownload(response.output.downloadUrl);
      const refreshed = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`);
      onBundle(refreshed);
      notify(`${response.output.filename} 파일을 만들었습니다 (${formatBytes(response.output.bytes)}).`);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "출력하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" data-testid="export-panel">
      <h2 style={{ margin: 0 }}>내보내기</h2>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={draft}
          onChange={(event) => setDraft(event.target.checked)}
          data-testid="draft-export-toggle"
        />
        초안으로 내보내기 (워터마크 표시)
      </label>

      {!draft && bundle.review.blockingCount > 0 && (
        <div className="notice notice-danger small">
          막는 검수 항목 {bundle.review.blockingCount}건이 남아 있어 판매용 출력은 서버에서 차단됩니다.
        </div>
      )}

      <label className="field">
        <span>분할 세로 상한 (px)</span>
        <input
          type="number"
          min={500}
          max={30000}
          value={maxHeight}
          onChange={(event) => setMaxHeight(Number(event.target.value) || 5000)}
          data-testid="max-height-input"
        />
      </label>

      <p className="small muted">
        채널: {bundle.channel.name} · 폭 {bundle.channel.width}px
        {bundle.channel.verified.width ? "" : " (사용자 지정)"} · 파일당 최대 {formatBytes(bundle.channel.maxBytes)}
        {bundle.channel.maxHeight
          ? ` · 세로 ${bundle.channel.maxHeight}px ${bundle.channel.verified.maxHeight ? "권장" : "(사용자 지정 · 공식 값 없음)"}`
          : " · 세로 상한은 사용자 지정"}
        {bundle.channel.sourceUrl && (
          <>
            {" "}
            ·{" "}
            <a href={bundle.channel.sourceUrl} target="_blank" rel="noreferrer">
              출처
            </a>{" "}
            (확인 {bundle.channel.checkedAt})
          </>
        )}
      </p>

      <div className="export-grid">
        {EXPORTS.map((item) => (
          <div className="export-option" key={item.kind}>
            <div>
              <strong>{item.label}</strong>
              <div className="small muted">{item.description}</div>
            </div>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy !== null}
              onClick={() => void runExport(item.kind)}
              data-testid={item.testid}
            >
              {busy === `export-${item.kind}` ? "만드는 중…" : "내려받기"}
            </button>
          </div>
        ))}
      </div>

      <h3>출력 기록</h3>
      {bundle.outputs.length === 0 && <p className="small muted">아직 만든 파일이 없습니다.</p>}
      <div className="output-list" data-testid="output-list">
        {bundle.outputs.map((output) => (
          <div className="output-item" key={output.id}>
            <span>
              {output.filename}
              <br />
              <span className="muted small">
                {formatBytes(output.bytes)} · {formatDate(output.createdAt)}
              </span>
            </span>
            <a className="btn btn-small" href={`/api/outputs/${output.id}`} data-testid={`download-${output.id}`}>
              내려받기
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}
