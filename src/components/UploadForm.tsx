"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/client/api";

const MAX_FILES = 2;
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
  const [templateId, setTemplateId] = useState("living");
  const [channelPresetId, setChannelPresetId] = useState("naver_smartstore");
  const [brandKitId, setBrandKitId] = useState("");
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

      router.push(`/projects/${data.project.id}`);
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
          <p className="muted">사진을 올리면 상품 원본 카드와 상세페이지 초안을 만들 수 있습니다.</p>
        </div>
        <a className="btn" href="/">
          목록으로
        </a>
      </div>

      <div className="upload-grid">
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
            <span className="muted small">JPG · PNG · WebP, 1~2장, 한 장 15MB 이하</span>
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
            업로드만으로는 유료 호출이 일어나지 않습니다. 초안은 편집기에서 범위와 비용을 확인한 뒤 실행합니다.
          </div>
        </div>

        <div className="card stack">
          <h2>2. 기본 정보</h2>

          <label className="field">
            <span>상품명 (선택)</span>
            <input
              type="text"
              value={title}
              placeholder="예: 스테인리스 텀블러 500ml"
              onChange={(event) => setTitle(event.target.value)}
              data-testid="product-title"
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
              <option value="coupang">쿠팡 (780×5,000px)</option>
              <option value="custom">사용자 지정</option>
            </select>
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
            {busy ? "올리는 중…" : "프로젝트 만들기"}
          </button>
        </div>
      </div>
    </div>
  );
}
