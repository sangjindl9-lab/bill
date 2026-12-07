"use client";

import { useState } from "react";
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
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(bundle.photos[0]?.id ?? null);
  const [derivativeId, setDerivativeId] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);

  const photo = bundle.photos.find((item) => item.id === selectedPhotoId) ?? bundle.photos[0] ?? null;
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
        <span className="small muted">{bundle.photos.length}/2장</span>
      </div>

      <div className="thumb-grid">
        {bundle.photos.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`thumb ${item.id === photo?.id ? "" : ""}`}
            style={{ padding: 0, cursor: "pointer", textAlign: "left", borderColor: item.id === photo?.id ? "#1f4d3f" : undefined }}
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

        {bundle.photos.length < 2 && (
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
                      {item.kind} · {formatDate(item.createdAt)}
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
                style={{ width: "100%", borderRadius: 8, border: "1px solid #ded9cf" }}
              />
              <figcaption className="small muted">원본 (변경되지 않음)</figcaption>
            </figure>
            {compare && activeDerivative && (
              <figure style={{ margin: 0, flex: 1, minWidth: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/projects/${projectId}/files/photos/${photo.id}?derivative=${activeDerivative.id}`}
                  alt="파생본"
                  style={{ width: "100%", borderRadius: 8, border: "1px solid #ded9cf" }}
                  data-testid="derivative-preview"
                />
                <figcaption className="small muted">파생본 ({activeDerivative.kind})</figcaption>
              </figure>
            )}
          </div>

          <p className="small muted">
            배경 제거·AI 배경 생성·모델 착용 컷은 2차 기능입니다. 1차에서는 원본을 보존한 채 자르기·확대·밝기·회전·단색 배경만
            파생본으로 만듭니다.
          </p>
        </>
      )}
    </div>
  );
}
