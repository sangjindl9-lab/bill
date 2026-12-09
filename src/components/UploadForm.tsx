"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/client/api";

const MAX_FILES = 4;
const ACCEPT = "image/jpeg,image/png,image/webp";

interface UploadFormProps {
  brandKits: { id: string; name: string }[];
}

export default function UploadForm({ brandKits }: UploadFormProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [templateId, setTemplateId] = useState("living");
  const [channelPresetId, setChannelPresetId] = useState("naver_smartstore");
  const [brandKitId, setBrandKitId] = useState("");
  const [reference, setReference] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function addFiles(incoming: FileList | File[]) {
    setError(null);
    const next = [...files];
    for (const file of Array.from(incoming)) {
      if (next.length >= MAX_FILES) {
        setError(`사진은 ${MAX_FILES}장까지 올릴 수 있습니다.`);
        break;
      }
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setError(`${file.name}: JPG·PNG·WebP 사진만 올릴 수 있습니다.`);
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        setError(`${file.name}: 사진 한 장은 15MB 이하만 올릴 수 있습니다.`);
        continue;
      }
      next.push(file);
    }
    setFiles(next);
    setPreviews(next.map((file) => URL.createObjectURL(file)));
  }

  function removeFile(index: number) {
    const next = files.filter((_, i) => i !== index);
    setFiles(next);
    setPreviews(next.map((file) => URL.createObjectURL(file)));
  }

  async function submit() {
    if (files.length === 0) {
      setError("상품 사진을 1장 이상 올려 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      files.forEach((file) => form.append("photos", file));
      form.append("title", title);
      form.append("templateId", templateId);
      form.append("channelPresetId", channelPresetId);

      const data = await apiFetch<{ project: { id: string; brandKitId: string | null } }>("/api/projects", {
        method: "POST",
        body: form,
      });

      if (brandKitId) {
        await apiFetch(`/api/projects/${data.project.id}`, {
          method: "PATCH",
          body: JSON.stringify({ brandKitId }),
        });
      }

      if (reference) {
        const themeForm = new FormData();
        themeForm.append("reference", reference);
        await apiFetch(`/api/projects/${data.project.id}/theme`, { method: "POST", body: themeForm });
      }

      // 판매자가 직접 적은 내용은 AI 보다 우선한다. (비어 있으면 AI가 채운다)
      const sellerFacts: { kind: string; label: string; value: string }[] = [];
      if (description.trim()) sellerFacts.push({ kind: "description", label: "상세 설명", value: description.trim() });
      if (price.trim()) sellerFacts.push({ kind: "price", label: "판매가", value: price.trim() });
      for (const fact of sellerFacts) {
        const created = await apiFetch<{ fact: { id: string } }>(`/api/projects/${data.project.id}/facts`, {
          method: "POST",
          body: JSON.stringify({ ...fact, source: "seller_input" }),
        });
        await apiFetch(`/api/projects/${data.project.id}/facts/${created.fact.id}`, {
          method: "PATCH",
          body: JSON.stringify({ value: fact.value, approve: true }),
        });
      }

      router.push(`/projects/${data.project.id}?auto=1`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "프로젝트를 만들지 못했습니다.");
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>새 상품</h1>
          <p className="muted">사진 1~4장을 올리면 AI가 사용·연출·디테일·추가 컷 4장과 판매 문구까지 만들어 드려요.</p>
        </div>
        <a className="btn" href="/workspace">
          작업실로
        </a>
      </div>

      <div className="upload-grid">
        <div className="stack" style={{ gap: 18 }}>
          <div className="card stack">
            <h2>1. 상품 사진</h2>
          <div
            className={`dropzone ${dragging ? "dragging" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (event.dataTransfer.files) addFiles(event.dataTransfer.files);
            }}
            data-testid="dropzone"
          >
            <strong>사진을 끌어다 놓거나 눌러서 선택하세요</strong>
            <span className="muted small">JPG · PNG · WebP, 최대 4장, 한 장 15MB 이하</span>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              data-testid="photo-input"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>

          {previews.length > 0 && (
            <div className="thumb-grid" data-testid="selected-photos">
              {previews.map((src, index) => (
                <div className="thumb" key={`${src}-${index}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`올린 사진 ${index + 1}`} />
                  <div className="thumb-body">
                    <span className="muted">{files[index]?.name}</span>
                    <button type="button" className="btn btn-small" onClick={() => removeFile(index)}>
                      빼기
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

            <div className="notice notice-info small">
              사진을 올리면 AI가 상품을 읽고 사용·연출·디테일·추가 컷 4장과 세일즈 카피를 만들어 상세페이지를 완성합니다.
              만들어진 페이지는 편집·검수 후 JPG/PNG·HTML로 내려받을 수 있어요.
            </div>
          </div>

          <div className="card stack up-tips" data-testid="photo-tips">
            <h2>사진 1장으로 잘 나오게</h2>
            <ul className="up-tip-list">
              <li>배경이 단정한 사진(흰색·아이보리)이 착용컷·연출컷과 가장 자연스럽게 어울립니다.</li>
              <li>상품이 화면의 70% 이상 차게 찍으면 AI가 모양·색을 더 정확히 읽습니다.</li>
              <li>정면 1장 + 디테일 1장을 올리면 소재·형태 묘사가 풍부해집니다.</li>
              <li>용량·재질·인증처럼 사진에 없는 정보는 AI가 만들지 않습니다. 2번 기본 정보에 직접 적어 주세요.</li>
            </ul>
            <a className="ws-guide-link" href="/guide">
              전체 설명서 보기 →
            </a>
          </div>
        </div>

        <div className="card stack">
          <h2>2. 기본 정보</h2>

          <label className="field">
            <span>상품명 (선택 · 비우면 AI가 사진을 보고 정합니다)</span>
            <input
              type="text"
              value={title}
              placeholder="예: 스테인리스 텀블러 500ml"
              onChange={(event) => setTitle(event.target.value)}
              data-testid="product-title"
            />
          </label>

          <label className="field">
            <span>상세 설명 (선택 · 직접 쓰면 AI가 이 내용을 우선 반영)</span>
            <textarea
              value={description}
              placeholder="예: 가벼운 캔버스 소재, 노트북이 들어가는 넉넉한 수납, 매일 들기 좋은 데일리백"
              onChange={(event) => setDescription(event.target.value)}
              data-testid="product-description"
              rows={3}
            />
          </label>

          <label className="field">
            <span>판매가 (선택)</span>
            <input
              type="text"
              value={price}
              placeholder="예: 39,000원"
              onChange={(event) => setPrice(event.target.value)}
              data-testid="product-price"
            />
          </label>

          <label className="field">
            <span>템플릿</span>
            <select value={templateId} onChange={(event) => setTemplateId(event.target.value)} data-testid="template-select">
              <option value="living">생활용품</option>
              <option value="fashion">패션잡화</option>
              <option value="digital">디지털 액세서리</option>
            </select>
          </label>

          <label className="field">
            <span>채널</span>
            <select
              value={channelPresetId}
              onChange={(event) => setChannelPresetId(event.target.value)}
              data-testid="channel-select"
            >
              <option value="naver_smartstore">네이버 스마트스토어 (848px)</option>
              <option value="naver_smartstore_860">네이버 스마트스토어 (860px)</option>
              <option value="coupang">쿠팡 (780×5,000px)</option>
              <option value="toss_shopping">토스쇼핑 (1080px)</option>
              <option value="own_mall">자사몰·11번가 (1000px)</option>
              <option value="custom">사용자 지정</option>
            </select>
          </label>

          <label className="field">
            <span>레퍼런스 색감 (선택)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setReference(event.target.files?.[0] ?? null)}
              data-testid="reference-select"
            />
            <span className="small muted">마음에 드는 상세페이지·브랜드 이미지를 올리면 색감을 뽑아 전체에 적용합니다.</span>
          </label>

          {brandKits.length > 0 && (
            <label className="field">
              <span>브랜드 키트 (선택)</span>
              <select value={brandKitId} onChange={(event) => setBrandKitId(event.target.value)} data-testid="brand-kit-select">
                <option value="">사용 안 함</option>
                {brandKits.map((kit) => (
                  <option value={kit.id} key={kit.id}>
                    {kit.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {error && (
            <div className="notice notice-danger" data-testid="upload-error" role="alert">
              {error}
            </div>
          )}

          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy} data-testid="submit-project">
            {busy ? "올리는 중…" : "AI 상세페이지 만들기"}
          </button>
        </div>
      </div>
    </div>
  );
}
