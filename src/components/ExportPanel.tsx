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

function triggerDownload(url: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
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
  {
    kind: "bundle_zip",
    label: "상품 콘텐츠 묶음 ZIP",
    description: "썸네일(1:1)·옵션 이미지·상세 이미지·상품명·구매 문구·키워드 후보·상품정보고시를 한 번에.",
    testid: "export-bundle",
  },
];

export default function ExportPanel({ projectId, bundle, busy, setBusy, onBundle, notify }: Props) {
  const [draft, setDraft] = useState(bundle.project.status !== "approved" && bundle.project.status !== "downloaded");
  const [maxHeight, setMaxHeight] = useState(bundle.channel.maxHeight ?? 5000);
  const [locale, setLocale] = useState<"ko" | "en" | "ja">("ko");

  async function runExport(kind: string) {
    setBusy(`export-${kind}`);
    try {
      const response = await apiFetch<OutputResponse>(`/api/projects/${projectId}/export`, {
        method: "POST",
        body: JSON.stringify({
          kind,
          draft,
          maxHeight: kind === "split_zip" ? maxHeight : undefined,
          locale,
        }),
      });
      triggerDownload(response.output.downloadUrl, response.output.filename);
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
        <span>출력 언어</span>
        <select value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)} data-testid="export-locale">
          <option value="ko">한국어 (ko)</option>
          <option value="en">English (en)</option>
          <option value="ja">日本語 (ja)</option>
        </select>
      </label>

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

      <details className="card" data-testid="bundle-preview">
        <summary>묶음 ZIP 구성 미리보기</summary>
        <ul className="small">
          <li><code>thumbnail_1x1.jpg</code> — 대표 사진 1:1 썸네일</li>
          <li><code>option_XX_역할.jpg</code> — 옵션·사진 컷(800×800)</li>
          <li><code>detail_full.jpg</code> — 상세 세로 이미지</li>
          <li><code>product_name.txt</code> · <code>purchase_points.txt</code></li>
          <li><code>keywords.txt</code> — <strong>참고용 키워드 후보 — 검색 상위 노출·매출 보장 아님</strong></li>
          <li><code>product_info_notice.html</code> — 상품정보제공고시 표(승인된 사실만)</li>
          <li><code>bundle_manifest.json</code> — 구성·언어·연출 컷·면책 문구</li>
        </ul>
        <p className="small muted">ZIP 파일명: <code>SKU_bundle_{locale}_vNNN.zip</code></p>
      </details>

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
