"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { BrandKit } from "@/lib/domain/types";

export default function BrandKitPage() {
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [selected, setSelected] = useState<BrandKit | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const data = await apiFetch<{ brandKits: BrandKit[] }>("/api/brand-kits");
      setKits(data.brandKits);
      setSelected((current) => current ?? data.brandKits[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "브랜드 키트를 불러오지 못했습니다.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ brandKit: BrandKit }>("/api/brand-kits", {
        method: "POST",
        body: JSON.stringify({ name: name.trim() }),
      });
      setName("");
      await load();
      setSelected(data.brandKit);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function update(patch: Partial<BrandKit>) {
    if (!selected) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ brandKit: BrandKit }>(`/api/brand-kits/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setSelected(data.brandKit);
      await load();
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(file: File) {
    if (!selected) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("logo", file);
      const data = await apiFetch<{ brandKit: BrandKit }>(`/api/brand-kits/${selected.id}/logo`, {
        method: "POST",
        body: form,
      });
      setSelected(data.brandKit);
      await load();
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "로고를 올리지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="brand-kit-page">
      <div className="page-head">
        <div>
          <h1>브랜드 키트</h1>
          <p className="muted">
            로고·색상·글꼴·말투·금칙어·공통 안내를 저장합니다. 새 상품에 적용해도 이전 상품의 사진·SKU·사양은 따라오지 않습니다.
          </p>
        </div>
      </div>

      {error && <div className="notice notice-danger">{error}</div>}

      <div className="card row">
        <input
          type="text"
          value={name}
          placeholder="브랜드 이름"
          onChange={(event) => setName(event.target.value)}
          style={{ flex: 1 }}
          data-testid="brand-kit-name"
        />
        <button type="button" className="btn btn-primary" onClick={create} disabled={busy} data-testid="create-brand-kit">
          브랜드 키트 만들기
        </button>
      </div>

      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="card stack" style={{ minWidth: 220 }}>
          <h2>목록</h2>
          {kits.length === 0 && <p className="small muted">아직 없습니다.</p>}
          {kits.map((kit) => (
            <button
              type="button"
              key={kit.id}
              className={`side-item ${selected?.id === kit.id ? "" : ""}`}
              aria-current={selected?.id === kit.id}
              onClick={() => setSelected(kit)}
            >
              {kit.name}
            </button>
          ))}
        </div>

        {selected && (
          <div className="card stack" style={{ flex: 1 }}>
            <h2>{selected.name}</h2>

            <div className="row">
              <label className="field">
                <span>주 색상</span>
                <input
                  type="color"
                  value={selected.colors.primary}
                  onChange={(event) => void update({ colors: { ...selected.colors, primary: event.target.value } })}
                />
              </label>
              <label className="field">
                <span>보조 색상</span>
                <input
                  type="color"
                  value={selected.colors.secondary}
                  onChange={(event) => void update({ colors: { ...selected.colors, secondary: event.target.value } })}
                />
              </label>
              <label className="field">
                <span>배경 색상</span>
                <input
                  type="color"
                  value={selected.colors.background}
                  onChange={(event) => void update({ colors: { ...selected.colors, background: event.target.value } })}
                />
              </label>
            </div>

            <label className="field">
              <span>글꼴</span>
              <select value={selected.fontFamily} onChange={(event) => void update({ fontFamily: event.target.value })}>
                <option value="'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif">본고딕 계열</option>
                <option value="'Noto Serif KR', serif">본명조 계열</option>
                <option value="system-ui, sans-serif">시스템 기본</option>
              </select>
            </label>

            <label className="field">
              <span>말투</span>
              <input
                type="text"
                defaultValue={selected.tone}
                onBlur={(event) => void update({ tone: event.target.value })}
                data-testid="brand-tone"
              />
            </label>

            <label className="field">
              <span>금칙어 (쉼표로 구분)</span>
              <input
                type="text"
                defaultValue={selected.bannedWords.join(", ")}
                onBlur={(event) =>
                  void update({
                    bannedWords: event.target.value
                      .split(",")
                      .map((word) => word.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>

            <label className="field">
              <span>공통 안내 (배송·교환 등 승인된 문구)</span>
              <textarea
                defaultValue={selected.commonNotices}
                onBlur={(event) => void update({ commonNotices: event.target.value })}
                data-testid="brand-notices"
              />
            </label>

            <div className="field">
              <span>로고</span>
              {selected.logoAssetId && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={`/api/brand-kits/${selected.id}/logo`}
                  alt="브랜드 로고"
                  style={{ maxHeight: 60, objectFit: "contain", border: "1px solid #ded9cf", borderRadius: 8, padding: 6 }}
                />
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadLogo(file);
                  event.target.value = "";
                }}
              />
            </div>

            <p className="small muted">
              템플릿 복제 시 레이아웃·스타일만 복사되고, 이전 상품의 사진·SKU·사양·판매 조건은 복사되지 않습니다.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
