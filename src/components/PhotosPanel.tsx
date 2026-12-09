"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import { PHOTO_ROLES, PHOTO_ROLE_LABEL, type ProjectBundle } from "@/lib/domain/types";
import type { ToastState } from "./Editor";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  busy: string | null;
  setBusy: (value: string | null) => void;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
}

const DERIVATIVE_ACTIONS: { kind: string; label: string; params: Record<string, number | string> }[] = [
  { kind: "zoom", label: "가운데 확대 1.5×", params: { factor: 1.5 } },
  { kind: "brightness", label: "밝게 1.1×", params: { factor: 1.1 } },
  { kind: "rotate", label: "3° 회전", params: { degrees: 3 } },
  { kind: "background", label: "흰 배경 채우기", params: { color: "#ffffff" } },
];

export default function PhotosPanel({ projectId, bundle, busy, setBusy, onBundle, notify }: Props) {
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(bundle.photos.find((item) => item.role !== "banner")?.id ?? null);
  const [derivativeId, setDerivativeId] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [stagedMode, setStagedMode] = useState<"remove_bg" | "studio_solid" | "studio_gradient">("studio_solid");
  const [stagedColor, setStagedColor] = useState("#f8fafc");
  const [stagedGradientTo, setStagedGradientTo] = useState("#e2e8f0");
  const [stagedPadding, setStagedPadding] = useState(8);
  const [stagedShadow, setStagedShadow] = useState(true);
  const [stagedProvider, setStagedProvider] = useState("local_sharp");
  const [providers, setProviders] = useState<{ id: string; label: string; external: boolean; estimatedKrw: number }[]>([]);

  useEffect(() => {
    apiFetch<{ providers: { id: string; label: string; external: boolean; estimatedKrw: number }[] }>("/api/providers/bg")
      .then((data) => setProviders(data.providers))
      .catch(() => setProviders([{ id: "local_sharp", label: "로컬 Sharp(무료)", external: false, estimatedKrw: 0 }]));
  }, []);

  const photos = bundle.photos.filter((item) => item.role !== "banner");
  const photo = photos.find((item) => item.id === selectedPhotoId) ?? photos[0] ?? null;
  const photosDerivatives = bundle.derivatives.filter((item) => item.photoId === photo?.id);
  const activeDerivative = photosDerivatives.find((item) => item.id === derivativeId) ?? null;

  async function changeRole(role: string) {
    if (!photo) return;
    setBusy("photo-role");
    try {
      const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}/photos/${photo.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      onBundle(next);
      notify("사진 역할을 바꿨습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "역할을 바꾸지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function createDerivative(kind: string, params: Record<string, number | string>) {
    if (!photo) return;
    setBusy("derivative");
    try {
      const response = await apiFetch<{
        derivative: { id: string };
        notes: string[];
        bundle: ProjectBundle;
      }>(`/api/projects/${projectId}/photos/${photo.id}/derivatives`, {
        method: "POST",
        body: JSON.stringify({ kind, params }),
      });
      onBundle(response.bundle);
      setDerivativeId(response.derivative.id);
      setCompare(true);
      notify(response.notes.join(" ") || "원본은 그대로 두고 파생본을 만들었습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "파생본을 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function createMotionGif() {
    if (!photo) return;
    setBusy("gif");
    try {
      const response = await apiFetch<{ photo: { id: string; originalName: string }; frames: number; downloadUrl: string; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/motion`,
        { method: "POST", body: JSON.stringify({ photoIds: [photo.id], mode: "zoom" }) },
      );
      onBundle(response.bundle);
      setSelectedPhotoId(response.photo.id);
      notify(`움직이는 GIF를 만들었습니다 (${response.frames}프레임 · AI 추가 비용 0원).`);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "GIF를 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function uploadReference(file: File) {
    setBusy("theme");
    try {
      const form = new FormData();
      form.append("reference", file);
      const response = await apiFetch<{ palette: { mood: string; primary: string; accent: string; background: string }; provider: string; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/theme`,
        { method: "POST", body: form },
      );
      onBundle(response.bundle);
      notify(`레퍼런스 색감을 적용했습니다 · ${response.palette.mood}`);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "레퍼런스 색감을 읽지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function clearTheme() {
    setBusy("theme");
    try {
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/theme`, { method: "DELETE" });
      onBundle(response.bundle);
      notify("레퍼런스 색감을 해제하고 템플릿 색으로 돌렸습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "색감을 해제하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function createStagedCut() {
    if (!photo) return;
    setBusy("staged");
    try {
      const response = await apiFetch<{
        derivative: { id: string };
        notes: string[];
        bundle: ProjectBundle;
        estimateKrw: number;
        chargedKrw: number;
        providerId: string;
      }>(`/api/projects/${projectId}/photos/${photo.id}/staged`, {
        method: "POST",
        body: JSON.stringify({
          mode: stagedMode,
          color: stagedMode === "remove_bg" ? undefined : stagedColor,
          gradientTo: stagedMode === "studio_gradient" ? stagedGradientTo : undefined,
          paddingPct: stagedPadding,
          shadow: stagedShadow,
          providerId: stagedProvider,
          maxCostKrw: 0,
        }),
      });
      onBundle(response.bundle);
      setDerivativeId(response.derivative.id);
      setCompare(true);
      notify(
        `${response.notes.join(" ") || "연출 컷을 만들었습니다."} (비용 ${response.estimateKrw.toLocaleString("ko-KR")}원)`,
      );
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "연출 컷을 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function addPhoto(file: File) {
    setBusy("photo-add");
    try {
      const form = new FormData();
      form.append("photo", file);
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/photos`, {
        method: "POST",
        body: form,
      });
      onBundle(response.bundle);
      notify("사진을 추가했습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "사진을 추가하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" data-testid="photos-panel">
      <div className="row between">
        <h2 style={{ margin: 0 }}>사진 작업실</h2>
        <span className="small muted">{photos.length}/4장</span>
      </div>

      <div className="thumb-grid">
        {photos.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`thumb ${item.id === photo?.id ? "" : ""}`}
            style={{ padding: 0, cursor: "pointer", textAlign: "left", borderColor: item.id === photo?.id ? "#2563eb" : undefined }}
            onClick={() => {
              setSelectedPhotoId(item.id);
              setDerivativeId(null);
              setCompare(false);
            }}
            data-testid={`select-photo-${item.id}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/projects/${projectId}/files/photos/${item.id}`} alt={item.originalName} />
            <div className="thumb-body">
              <span>{PHOTO_ROLE_LABEL[item.role]}</span>
              <span className="muted">
                {item.width}×{item.height}
              </span>
            </div>
          </button>
        ))}

        {photos.length < 2 && (
          <label className="thumb" style={{ display: "grid", placeItems: "center", height: 140, cursor: "pointer" }}>
            <span className="small">사진 추가</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              data-testid="add-photo-input"
              disabled={busy !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void addPhoto(file);
                event.target.value = "";
              }}
            />
          </label>
        )}
      </div>

      <div className="stack card" style={{ padding: 14 }} data-testid="motion-section">
        <strong>움직이는 GIF 연출컷</strong>
        <p className="small muted" style={{ margin: 0 }}>
          선택한 사진으로 천천히 줌인·패닝하는 GIF를 만듭니다. 이미 만든 사진을 쓰므로 <strong>AI 추가 비용 0원</strong>입니다.
        </p>
        <div className="row">
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void createMotionGif()}
            disabled={busy !== null || !photo}
            data-testid="make-gif"
          >
            {busy === "gif" ? "GIF 만드는 중…" : "선택한 사진으로 GIF 만들기"}
          </button>
          <span className="small muted">{photo ? photo.originalName : "사진을 선택하세요"}</span>
        </div>
        <div className="stack small" data-testid="gif-list">
          {photos
            .filter((item) => item.mime === "image/gif")
            .map((item) => (
              <div className="row between" key={item.id}>
                <span>
                  {item.originalName} · {item.width}×{item.height}
                </span>
                <a className="btn btn-small" href={`/api/projects/${projectId}/files/photos/${item.id}?download=1`} data-testid={`download-gif-${item.id}`}>
                  GIF 내려받기
                </a>
              </div>
            ))}
          {photos.every((item) => item.mime !== "image/gif") && (
            <span className="muted">아직 만든 GIF가 없습니다.</span>
          )}
        </div>
      </div>

      <div className="stack card" style={{ padding: 14 }} data-testid="theme-section">
        <strong>레퍼런스 색감</strong>
        <p className="small muted" style={{ margin: 0 }}>
          마음에 드는 상세페이지·브랜드 이미지를 올리면 대표 색·포인트 색·배경 톤을 뽑아 페이지 전체에 적용합니다.
        </p>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy !== null}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadReference(file);
            event.target.value = "";
          }}
          data-testid="reference-input"
        />
        {bundle.project.palette ? (
          <div className="stack" data-testid="theme-swatches">
            <div className="row">
              {[bundle.project.palette.primary, bundle.project.palette.accent, bundle.project.palette.background, bundle.project.palette.text].map((color) => (
                <span
                  key={color}
                  title={color}
                  style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid rgba(0,0,0,0.12)", background: color }}
                />
              ))}
              <span className="small">{bundle.project.palette.mood}</span>
            </div>
            <button type="button" className="btn btn-small" onClick={() => void clearTheme()} disabled={busy !== null} data-testid="clear-theme">
              색감 해제
            </button>
          </div>
        ) : (
          <span className="small muted">아직 적용한 레퍼런스가 없습니다. 템플릿 기본 색을 씁니다.</span>
        )}
      </div>

      {photo && (
        <>
          <label className="field">
            <span>사진 역할</span>
            <select value={photo.role} onChange={(event) => void changeRole(event.target.value)} data-testid="photo-role-select">
              {PHOTO_ROLES.map((role) => (
                <option value={role} key={role}>
                  {PHOTO_ROLE_LABEL[role]}
                </option>
              ))}
            </select>
          </label>

          {photo.warnings.length > 0 && (
            <div className="notice notice-warn small" data-testid="photo-warnings">
              {photo.warnings.map((warning) => (
                <div key={warning.code}>· {warning.message}</div>
              ))}
            </div>
          )}

          <div className="stack" data-testid="staged-cut-section">
            <span className="small muted">연출 컷 만들기 — 배경 정리·스튜디오 합성 (원본은 바뀌지 않습니다)</span>
            <div className="row">
              <select
                value={stagedMode}
                onChange={(event) => setStagedMode(event.target.value as typeof stagedMode)}
                data-testid="staged-mode"
                aria-label="연출 컷 방식"
              >
                <option value="remove_bg">배경 정리</option>
                <option value="studio_solid">스튜디오 단색</option>
                <option value="studio_gradient">스튜디오 그라데이션</option>
              </select>
              {stagedMode !== "remove_bg" && (
                <input
                  type="color"
                  value={stagedColor}
                  onChange={(event) => setStagedColor(event.target.value)}
                  aria-label="배경색"
                  style={{ width: 44, height: 34, padding: 2 }}
                />
              )}
              {stagedMode === "studio_gradient" && (
                <input
                  type="color"
                  value={stagedGradientTo}
                  onChange={(event) => setStagedGradientTo(event.target.value)}
                  aria-label="그라데이션 끝 색"
                  style={{ width: 44, height: 34, padding: 2 }}
                />
              )}
            </div>
            <label className="field">
              <span>여백 {stagedPadding}%</span>
              <input
                type="range"
                min={0}
                max={30}
                value={stagedPadding}
                onChange={(event) => setStagedPadding(Number(event.target.value))}
                data-testid="staged-padding"
              />
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={stagedShadow} onChange={(event) => setStagedShadow(event.target.checked)} />
              바닥 그림자 넣기
            </label>
            <label className="field">
              <span>이미지 제공자</span>
              <select value={stagedProvider} onChange={(event) => setStagedProvider(event.target.value)} data-testid="staged-provider">
                {providers.map((provider) => (
                  <option value={provider.id} key={provider.id}>
                    {provider.label} · 예상 {provider.estimatedKrw.toLocaleString("ko-KR")}원
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void createStagedCut()} data-testid="staged-create">
                {busy === "staged" ? "만드는 중…" : "연출 컷 만들기"}
              </button>
              <span className="small muted">로컬은 무료, 외부 어댑터는 유료·미검증(호출 안 함)</span>
            </div>
          </div>

          <div className="stack">
            <span className="small muted">보정 파생본 만들기 (원본은 바뀌지 않습니다)</span>
            <div className="row">
              {DERIVATIVE_ACTIONS.map((action) => (
                <button
                  type="button"
                  key={action.kind}
                  className="btn btn-small"
                  disabled={busy !== null}
                  onClick={() => void createDerivative(action.kind, action.params)}
                  data-testid={`derivative-${action.kind}`}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </div>

          {photosDerivatives.length > 0 && (
            <div className="stack">
              <label className="field">
                <span>파생본</span>
                <select
                  value={derivativeId ?? ""}
                  onChange={(event) => setDerivativeId(event.target.value || null)}
                  data-testid="derivative-select"
                >
                  <option value="">원본 보기</option>
                  {photosDerivatives.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.staged ? `연출 컷 · ${item.label}` : item.kind} · {formatDate(item.createdAt)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={compare}
                  onChange={(event) => setCompare(event.target.checked)}
                  data-testid="compare-toggle"
                />
                원본과 나란히 비교
              </label>
            </div>
          )}

          <div className="row" style={{ alignItems: "flex-start" }}>
            <figure style={{ margin: 0, flex: 1, minWidth: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/projects/${projectId}/files/photos/${photo.id}`}
                alt="원본"
                style={{ width: "100%", borderRadius: 8, border: "1px solid #e2e8f0" }}
              />
              <figcaption className="small muted">원본 (변경되지 않음)</figcaption>
            </figure>
            {compare && activeDerivative && (
              <figure style={{ margin: 0, flex: 1, minWidth: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/projects/${projectId}/files/photos/${photo.id}?derivative=${activeDerivative.id}`}
                  alt="파생본"
                  style={{ width: "100%", borderRadius: 8, border: "1px solid #e2e8f0" }}
                  data-testid="derivative-preview"
                />
                <figcaption className="small muted">
                  {activeDerivative.staged && <span className="chip chip-approved">연출 컷</span>}{" "}
                  파생본 ({activeDerivative.staged ? activeDerivative.label : activeDerivative.kind}) · 원본 불변
                </figcaption>
              </figure>
            )}
          </div>

          <p className="small muted">
            연출 컷은 항상 <strong>연출 컷</strong> 배지와 제공자·설정 메타데이터로 원본과 구분해 저장됩니다. 외부 유료 이미지 생성
            어댑터는 예상 비용·예산 연동만 구현했고 이번 검증에서는 실제 호출하지 않았습니다(미검증).
          </p>
        </>
      )}
    </div>
  );
}
