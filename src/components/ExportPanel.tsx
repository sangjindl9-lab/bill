"use client";

import { useEffect, useState } from "react";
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

interface PlanAccessResponse {
  currentPlan: { id: string; name: string };
  usage: { bonus?: number; trialConsumed?: boolean };
  export?: { allowed: boolean; reason: string | null };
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
  {
    kind: "combined",
    label: "세로 합본 1장 (1080px)",
    description: "판매처 규격과 상관없이 1080px 폭으로 꽉 차게 그린 고해상도 합본 JPG 입니다.",
    testid: "export-combined",
  },
  {
    kind: "combined_png",
    label: "세로 합본 1장 (1080px PNG)",
    description: "글자 경계가 선명한 합본 PNG 입니다. 편집·인쇄용으로 쓰세요.",
    testid: "export-combined-png",
  },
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

const CHANNEL_CHOICES: { id: string; label: string }[] = [
  { id: "naver_smartstore", label: "네이버 스마트스토어 · 848px" },
  { id: "naver_smartstore_860", label: "네이버 스마트스토어 · 860px" },
  { id: "coupang", label: "쿠팡 · 780px" },
  { id: "toss_shopping", label: "토스쇼핑 · 1080px" },
  { id: "own_mall", label: "자사몰·11번가 · 1000px" },
  { id: "custom", label: "사용자 지정 · 1000px" },
];

export default function ExportPanel({ projectId, bundle, busy, setBusy, onBundle, notify }: Props) {
  const [draft, setDraft] = useState(bundle.project.status !== "approved" && bundle.project.status !== "downloaded");
  const [maxHeight, setMaxHeight] = useState(bundle.channel.maxHeight ?? 5000);
  const [locale, setLocale] = useState<"ko" | "en" | "ja">("ko");
  const [channelPresetId, setChannelPresetId] = useState(bundle.channel.id);
  const [thumbPhotoId, setThumbPhotoId] = useState(bundle.photos.find((photo) => photo.role === "hero")?.id ?? bundle.photos[0]?.id ?? "");
  const [thumbBadge, setThumbBadge] = useState("BEST");
  const [thumbHeadline, setThumbHeadline] = useState(bundle.project.title);
  const [thumbResult, setThumbResult] = useState<{ url: string; name: string } | null>(null);
  // 무료 체험은 미리보기·편집 전용 — 내보내기·다운로드는 유료 요금제에서 열린다(서버가 강제).
  const [exportAllowed, setExportAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<PlanAccessResponse>("/api/plans")
      .then((data) => {
        const allowed =
          data.export?.allowed ?? (data.currentPlan.id !== "free" || (data.usage.bonus ?? 0) > 0);
        setExportAllowed(allowed);
      })
      .catch(() => setExportAllowed(null));
  }, []);

  const locked = exportAllowed === false;

  async function makeThumbnail() {
    setBusy("thumbnail");
    try {
      const response = await apiFetch<{ photo: { originalName: string; id: string }; downloadUrl: string; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/thumbnail`,
        {
          method: "POST",
          body: JSON.stringify({ photoId: thumbPhotoId || null, badge: thumbBadge, headline: thumbHeadline }),
        },
      );
      onBundle(response.bundle);
      setThumbResult({ url: response.downloadUrl, name: response.photo.originalName });
      notify("1000×1000 대표 썸네일을 만들었습니다. 내려받기를 누르세요.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "썸네일을 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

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
          channelPresetId,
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

      {locked && (
        <div className="notice notice-info" data-testid="export-locked-notice">
          <strong>무료 체험은 미리보기·편집 전용입니다.</strong>
          <p className="small" style={{ margin: "6px 0 10px" }}>
            무료 체험 1건은 미리보기·편집 전용입니다. 유료 요금제로 전환하면 만든 상세페이지를 바로 내보낼 수 있어요.
          </p>
          <a className="btn btn-primary btn-small" href="/plans" data-testid="export-go-plans">
            요금제 보러가기
          </a>
        </div>
      )}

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

      <div className="notice notice-info small" data-testid="footer-notice">
        상세페이지는 13섹션 설득 흐름(첫 화면 → 공감 → 문제 → 전후 → 솔루션 → 사용법 → 확인 → 신뢰 → 혜택 → 안심 → 비교 → 필터 → 마지막 안내)으로 구성됩니다. 판매처 규격(쿠팡 780 · 네이버 848/860 · 토스 1080 · 자사몰 1000px)과 별도로, 어디에나 올릴 수 있는 <strong>1080px 세로 합본</strong>을 함께 뽑을 수 있습니다.
        <br />
        상세페이지 마지막에 제작사·결제·고객센터 푸터는 넣지 않습니다. 쇼핑몰에 올릴 상품 이미지로 바로 끝납니다.
        <br />
        연출·착용 컷을 쓴 경우 아래 문구를 상품 페이지 고지란에 함께 적어 주세요. “연출·착용 이미지 일부는 AI로 생성한 이미지이며, 실제 상품과 색·질감이 다르게 보일 수 있습니다.”
      </div>

      <label className="field">
        <span>출력 언어</span>
        <select value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)} data-testid="export-locale">
          <option value="ko">한국어 (ko)</option>
          <option value="en">English (en)</option>
          <option value="ja">日本語 (ja)</option>
        </select>
      </label>

      <label className="field">
        <span>판매처 규격 (출력 폭)</span>
        <select value={channelPresetId} onChange={(event) => setChannelPresetId(event.target.value)} data-testid="export-channel">
          {CHANNEL_CHOICES.map((choice) => (
            <option value={choice.id} key={choice.id}>
              {choice.label}
            </option>
          ))}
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
            {locked ? (
              <span className="btn btn-small" aria-disabled="true" style={{ opacity: 0.55, cursor: "not-allowed" }} data-testid={`${item.testid}-locked`}>
                🔒 유료 전환 후
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-small"
                disabled={busy !== null}
                onClick={() => void runExport(item.kind)}
                data-testid={item.testid}
              >
                {busy === `export-${item.kind}` ? "만드는 중…" : "내려받기"}
              </button>
            )}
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

      <div className="stack card" style={{ padding: 14 }} data-testid="thumbnail-panel">
        <h3 style={{ margin: 0 }}>대표 썸네일 1000×1000</h3>
        <p className="small muted" style={{ margin: 0 }}>
          상세페이지와 별도로 판매처 목록에 쓰는 정사각 썸네일을 만듭니다. 사진·배지·카피를 골라 주세요.
        </p>
        <label className="field">
          <span>사진</span>
          <select value={thumbPhotoId} onChange={(event) => setThumbPhotoId(event.target.value)} data-testid="thumb-photo">
            {bundle.photos.map((photo) => (
              <option value={photo.id} key={photo.id}>
                {photo.originalName}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            <span>배지</span>
            <input type="text" value={thumbBadge} maxLength={20} onChange={(event) => setThumbBadge(event.target.value)} data-testid="thumb-badge" />
          </label>
          <label className="field" style={{ flex: 2 }}>
            <span>카피</span>
            <input type="text" value={thumbHeadline} maxLength={60} onChange={(event) => setThumbHeadline(event.target.value)} data-testid="thumb-headline" />
          </label>
        </div>
        <div className="row">
          {locked ? (
            <span className="small muted" data-testid="thumbnail-locked">🔒 대표 썸네일 만들기·다운로드는 유료 전환 후 열립니다.</span>
          ) : (
            <>
              <button type="button" className="btn btn-small" onClick={() => void makeThumbnail()} disabled={busy !== null || bundle.photos.length === 0} data-testid="make-thumbnail">
                {busy === "thumbnail" ? "만드는 중…" : "1000×1000 썸네일 만들기"}
              </button>
              {thumbResult && (
                <a className="btn btn-small" href={thumbResult.url} data-testid="download-thumbnail">
                  {thumbResult.name} 내려받기
                </a>
              )}
            </>
          )}
        </div>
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
            {locked ? (
              <span className="small muted" data-testid={`download-locked-${output.id}`}>🔒 유료 전환 후 다운로드</span>
            ) : (
              <a className="btn btn-small" href={`/api/outputs/${output.id}`} data-testid={`download-${output.id}`}>
                내려받기
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
