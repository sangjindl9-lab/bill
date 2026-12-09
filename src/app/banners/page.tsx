"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import { BANNER_POSITION_LABEL, type BannerPosition, type FixedBanner } from "@/lib/domain/banners";

interface BannerRow extends FixedBanner {
  imageUrl: string;
}

const example = "이벤트 배너 · 배송/교환 안내 · 브랜드 인트로/아웃트로";

export default function BannersPage() {
  const [banners, setBanners] = useState<BannerRow[]>([]);
  const [name, setName] = useState("");
  const [position, setPosition] = useState<BannerPosition>("bottom");
  const [autoAttach, setAutoAttach] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    try {
      const data = await apiFetch<{ banners: BannerRow[] }>("/api/banners");
      setBanners(data.banners);
    } catch (err) {
      setError(err instanceof Error ? err.message : "고정 배너를 불러오지 못했습니다.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function upload() {
    if (!file) {
      setError("배너 이미지를 선택해 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("name", name.trim() || file.name.replace(/\.[^.]+$/, ""));
      form.append("position", position);
      form.append("autoAttach", autoAttach ? "true" : "false");
      form.append("image", file);
      await apiFetch<{ banner: BannerRow }>("/api/banners", { method: "POST", body: form });
      setName("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await load();
      setNotice("저장했습니다. 자동 첨부 ON 이면 새 상세페이지에 바로 붙습니다.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "배너를 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function update(banner: BannerRow, patch: Partial<FixedBanner>) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/banners/${banner.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function move(banner: BannerRow, direction: -1 | 1) {
    const index = banners.findIndex((item) => item.id === banner.id);
    const target = banners[index + direction];
    if (!target) return;
    setBusy(true);
    try {
      await Promise.all([
        apiFetch(`/api/banners/${banner.id}`, { method: "PATCH", body: JSON.stringify({ orderIndex: target.orderIndex }) }),
        apiFetch(`/api/banners/${target.id}`, { method: "PATCH", body: JSON.stringify({ orderIndex: banner.orderIndex }) }),
      ]);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "순서를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(banner: BannerRow) {
    if (!window.confirm(`'${banner.name}' 배너를 보관함에서 지울까요?\n이미 만든 상세페이지에 붙은 배너는 그대로 남습니다.`)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/banners/${banner.id}`, { method: "DELETE" });
      await load();
      setNotice("보관함에서 지웠습니다.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "지우지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" data-testid="banners-page">
      <div className="page-head">
        <div>
          <h1>고정 배너</h1>
          <p className="muted">
            쇼핑몰에서 늘 같은 자리에 들어가는 이미지({example})를 한 번 올려 두면, 새 상세페이지에 자동으로 붙거나
            에디터에서 클릭 한 번으로 상단·하단에 붙일 수 있습니다.
          </p>
        </div>
      </div>

      {error && (
        <div className="notice notice-danger" data-testid="banners-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice notice-info" data-testid="banners-notice">
          {notice}
        </div>
      )}

      <section className="card stack" data-testid="banner-upload">
        <h2>배너 올리기</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>이미지 (JPG·PNG·WEBP, 8MB 이하)</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              data-testid="banner-file"
            />
          </label>
          <label className="field">
            <span>이름</span>
            <input
              type="text"
              value={name}
              placeholder="예: 여름 세일 이벤트"
              onChange={(event) => setName(event.target.value)}
              data-testid="banner-name"
            />
          </label>
          <label className="field">
            <span>삽입 위치</span>
            <select
              value={position}
              onChange={(event) => setPosition(event.target.value as BannerPosition)}
              data-testid="banner-position"
            >
              <option value="top">상단 고정</option>
              <option value="bottom">하단 고정</option>
            </select>
          </label>
        </div>
        <label
          className="row"
          style={{
            alignItems: "center",
            gap: 10,
            padding: "12px 14px",
            border: "1px solid var(--line)",
            borderRadius: 12,
            background: "#fbfaf6",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={autoAttach}
            onChange={(event) => setAutoAttach(event.target.checked)}
            data-testid="banner-auto"
            style={{ width: 20, height: 20 }}
          />
          <span style={{ fontWeight: 700, fontSize: 14 }}>새 상세페이지에 자동 첨부</span>
          <span className="small muted">새 상품을 만들 때 이 위치에 자동으로 들어갑니다.</span>
        </label>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={upload} disabled={busy} data-testid="banner-save">
            {busy ? "저장 중…" : "배너 저장"}
          </button>
          <span className="small muted">
            권장 크기: 가로 860px 이상. 배너는 페이지 폭에 꽉 차게 들어가고, 글자가 이미지에 포함되어 있어야 합니다.
          </span>
        </div>
      </section>

      <section className="stack" data-testid="banner-list">
        <h2>보관함 ({banners.length})</h2>
        {banners.length === 0 && <p className="muted small">아직 저장한 배너가 없습니다.</p>}
        {banners.map((banner, index) => (
          <div className="card stack" key={banner.id} data-testid={`banner-item-${index}`}>
            <div className="row between" style={{ alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 320px", minWidth: 240 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={banner.imageUrl}
                  alt={banner.name}
                  style={{
                    width: "100%",
                    maxWidth: 420,
                    maxHeight: 220,
                    objectFit: "contain",
                    background: "#f7f5ef",
                    borderRadius: 12,
                    border: "1px solid var(--line)",
                    display: "block",
                  }}
                />
              </div>
              <div className="stack" style={{ flex: "1 1 260px", minWidth: 220 }}>
                <label className="field">
                  <span>이름</span>
                  <input
                    type="text"
                    value={banner.name}
                    onChange={(event) => update(banner, { name: event.target.value })}
                    data-testid={`banner-name-${index}`}
                  />
                </label>
                <label className="field">
                  <span>삽입 위치</span>
                  <select
                    value={banner.position}
                    onChange={(event) => update(banner, { position: event.target.value as BannerPosition })}
                  >
                    <option value="top">{BANNER_POSITION_LABEL.top}</option>
                    <option value="bottom">{BANNER_POSITION_LABEL.bottom}</option>
                  </select>
                </label>
                <label className="row small" style={{ alignItems: "center", gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={banner.autoAttach}
                    onChange={(event) => update(banner, { autoAttach: event.target.checked })}
                    data-testid={`banner-auto-${index}`}
                  />
                  새 상세페이지에 자동 첨부
                </label>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span
                    style={{
                      display: "inline-block",
                      padding: "3px 10px",
                      borderRadius: 999,
                      background: "rgba(31,77,63,0.1)",
                      color: "var(--primary)",
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {BANNER_POSITION_LABEL[banner.position]}
                  </span>
                  <span className="small muted">
                    {banner.width}×{banner.height} · {Math.round(banner.bytes / 1024)}KB
                  </span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-small" disabled={busy || index === 0} onClick={() => move(banner, -1)}>
                    위로
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy || index === banners.length - 1}
                    onClick={() => move(banner, 1)}
                  >
                    아래로
                  </button>
                  <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => remove(banner)} data-testid={`banner-delete-${index}`}>
                    삭제
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="card stack">
        <h2>에디터에서 붙이기</h2>
        <p className="small muted">
          상세페이지 편집 화면의 <b>블록</b> 탭에서 저장한 배너를 골라 <b>상단에 첨부</b>·<b>하단에 첨부</b>를 누르면 바로
          들어갑니다. 미리보기와 내보내기(JPG·분할 ZIP·HTML)에 모두 함께 출력됩니다.
        </p>
      </section>
    </div>
  );
}
