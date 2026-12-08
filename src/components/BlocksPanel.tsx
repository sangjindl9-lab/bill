"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";
import {
  BLOCK_LABEL,
  type AnyBlock,
  type BlockType,
  type ProjectBundle,
} from "@/lib/domain/types";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  block: AnyBlock | null;
  draft: Record<string, unknown> | null;
  onChange: (data: Record<string, unknown>) => void;
  onStyleChange: (style: Record<string, unknown>) => void;
  onAction: (action: "up" | "down" | "duplicate" | "hide" | "delete") => void;
  onAddBlock: (type: BlockType) => void;
  onRunDraft: (options: { maxCostKrw: number; includeFactCandidates: boolean; photoIds: string[] }) => void;
  onRunAi: (instruction: string) => void;
  busy: string | null;
  proposal: { blockId: string; summary: string; data: Record<string, unknown> } | null;
  onApplyProposal: () => void;
  onCancelProposal: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  notify: (message: string, error?: boolean) => void;
}

interface AiSettings {
  mode: string;
  provider: string;
  model: string | null;
  externalCalls: boolean;
  keyConfigured: boolean;
  monthlyBudgetKrw: number;
  spentKrw: number;
  remainingKrw: number;
}

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (value && typeof value === "object") return Object.values(value).flatMap(stringsOf);
  return [];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export default function BlocksPanel(props: Props) {
  const { bundle, block, draft, onChange, onStyleChange, busy, proposal } = props;
  const [draftOpen, setDraftOpen] = useState(false);
  const [photoIds, setPhotoIds] = useState<string[]>(bundle.photos.map((photo) => photo.id));
  const [includeCandidates, setIncludeCandidates] = useState(false);
  const [maxCost, setMaxCost] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [settings, setSettings] = useState<AiSettings | null>(null);

  useEffect(() => {
    apiFetch<AiSettings>("/api/settings/ai")
      .then(setSettings)
      .catch(() => setSettings(null));
  }, []);

  const data = (draft ?? block?.data ?? {}) as Record<string, unknown>;
  const set = (patch: Record<string, unknown>) => onChange({ ...data, ...patch });
  const photos = bundle.photos;

  const draftPanel = (
    <div className="stack" data-testid="draft-panel">
      <button type="button" className="btn" onClick={() => setDraftOpen((open) => !open)} data-testid="draft-toggle">
        {draftOpen ? "AI 초안 설정 접기" : "AI 초안 만들기 (범위·비용 확인)"}
      </button>

      {draftOpen && (
        <div className="stack card" style={{ padding: 14 }}>
          <p className="small muted">
            {settings
              ? settings.externalCalls
                ? `제공자 ${settings.provider} · 모델 ${settings.model ?? "-"} · 남은 예산 ${settings.remainingKrw.toLocaleString("ko-KR")}원`
                : `유료 AI 꺼짐 · ${settings.provider} 로컬 모드 · 외부 전송 없음 · 비용 0원`
              : "AI 설정을 불러오는 중…"}
          </p>

          <div className="field">
            <span>전송할 사진</span>
            {photos.map((photo) => (
              <label className="checkbox" key={photo.id}>
                <input
                  type="checkbox"
                  checked={photoIds.includes(photo.id)}
                  onChange={(event) => {
                    setPhotoIds((current) =>
                      event.target.checked
                        ? [...current, photo.id]
                        : current.filter((id) => id !== photo.id),
                    );
                  }}
                />
                {photo.originalName}
              </label>
            ))}
            {photos.length === 0 && <span className="small muted">사진이 없습니다.</span>}
          </div>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={includeCandidates}
              onChange={(event) => setIncludeCandidates(event.target.checked)}
              data-testid="include-candidates"
            />
            확인되지 않은 사실 후보도 참고용으로 함께 전송
          </label>

          <Field label="작업별 최대 비용 (원)">
            <input
              type="number"
              min={0}
              max={1000000}
              value={maxCost}
              onChange={(event) => setMaxCost(Number(event.target.value) || 0)}
              data-testid="max-cost"
            />
          </Field>

          <p className="small muted">
            유료 AI는 기본 OFF이고 월 예산은 0원입니다. 예산을 넘는 요청은 외부로 전송되지 않습니다. 같은 버튼을 여러 번
            눌러도 한 번만 실행됩니다.
          </p>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              data-testid="confirm-scope"
            />
            전송 범위와 비용 상한을 확인했습니다.
          </label>

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== null || !confirmed || photoIds.length === 0}
            onClick={() => props.onRunDraft({ maxCostKrw: maxCost, includeFactCandidates: includeCandidates, photoIds })}
            data-testid="run-draft"
          >
            {busy === "draft" ? "초안 만드는 중…" : "초안 만들기 실행"}
          </button>
        </div>
      )}
    </div>
  );

  if (!block) {
    return (
      <div className="stack">
        <h2 style={{ margin: 0 }}>블록 편집</h2>
        {draftPanel}
        <p className="small muted">왼쪽에서 블록을 선택하거나 아래에서 블록을 추가하세요.</p>
      </div>
    );
  }

  const heroData = data as { heading?: string; subheading?: string; badge?: string; imagePhotoId?: string | null };
  const hookData = data as { eyebrow?: string; title?: string; body?: string; bullets?: string[]; detailTitle?: string; detailBody?: string };
  const pointsData = data as { title?: string; items?: { title: string; body: string; photoId?: string | null; tag?: string }[] };
  const galleryData = data as { title?: string; items?: { photoId: string | null; caption: string }[] };
  const usageData = data as { title?: string; steps?: string[]; note?: string };
  const specData = data as { title?: string; rows?: { label: string; value: string }[]; showOptions?: boolean };
  const componentsData = data as { title?: string; items?: string[]; cautions?: string[] };
  const faqData = data as {
    title?: string;
    items?: { q: string; a: string }[];
    shipping?: string;
    exchange?: string;
  };

  return (
    <div className="stack" data-testid="blocks-panel">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{BLOCK_LABEL[block.type]}</h2>
        <div className="row" style={{ gap: 4 }}>
          <button type="button" className="btn btn-small" onClick={props.onUndo} disabled={!props.canUndo} data-testid="undo">
            실행 취소
          </button>
          <button type="button" className="btn btn-small" onClick={props.onRedo} disabled={!props.canRedo} data-testid="redo">
            다시 실행
          </button>
        </div>
      </div>

      <div className="row">
        <button type="button" className="btn btn-small" onClick={() => props.onAction("up")}>
          위로
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("down")}>
          아래로
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("duplicate")}>
          복제
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("hide")} data-testid="toggle-visible">
          {block.visible ? "숨기기" : "보이기"}
        </button>
        <button type="button" className="btn btn-small btn-danger" onClick={() => props.onAction("delete")} data-testid="delete-block">
          삭제
        </button>
      </div>

      {block.recheck && (
        <div className="notice notice-warn small" data-testid="block-recheck-banner">
          재검수 필요: {block.recheckReason}
        </div>
      )}

      {draftPanel}

      <div className="block-editor" data-testid="block-editor">
        {block.type === "hero" && (
          <>
            <Field label="제목">
              <input type="text" value={heroData.heading ?? ""} onChange={(event) => set({ heading: event.target.value })} data-testid="hero-heading" data-ndp-field="heading" />
            </Field>
            <Field label="부제">
              <input type="text" value={heroData.subheading ?? ""} onChange={(event) => set({ subheading: event.target.value })} data-ndp-field="subheading" />
            </Field>
            <Field label="배지 문구">
              <input type="text" value={heroData.badge ?? ""} onChange={(event) => set({ badge: event.target.value })} data-ndp-field="badge" />
            </Field>
            <Field label="대표 사진">
              <select
                value={heroData.imagePhotoId ?? ""}
                onChange={(event) => set({ imagePhotoId: event.target.value || null })}
                data-testid="hero-photo"
                data-ndp-field="imagePhotoId"
              >
                <option value="">선택 안 함</option>
                {photos.map((photo) => (
                  <option value={photo.id} key={photo.id}>
                    {photo.originalName}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}

        {block.type === "hook" && (
          <>
            <Field label="영문 라벨">
              <input type="text" value={hookData.eyebrow ?? ""} onChange={(event) => set({ eyebrow: event.target.value })} data-ndp-field="eyebrow" />
            </Field>
            <Field label="제목">
              <input type="text" value={hookData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-testid="hook-title" data-ndp-field="title" />
            </Field>
            <Field label="본문 (첫 문단)">
              <textarea value={hookData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            <Field label="공감 포인트 (줄바꿈으로 구분)">
              <textarea
                value={(hookData.bullets ?? []).join("\n")}
                onChange={(event) => set({ bullets: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="bullets"
              />
            </Field>
            <Field label="상세 설명 제목">
              <input type="text" value={hookData.detailTitle ?? ""} onChange={(event) => set({ detailTitle: event.target.value })} data-ndp-field="detailTitle" />
            </Field>
            <Field label="상세 설명 본문">
              <textarea value={hookData.detailBody ?? ""} onChange={(event) => set({ detailBody: event.target.value })} data-ndp-field="detailBody" />
            </Field>
          </>
        )}

        {block.type === "points" && (
          <>
            <Field label="제목">
              <input type="text" value={pointsData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            {(pointsData.items ?? []).map((item, index) => (
              <div className="item-card" key={index}>
                <div className="row between">
                  <span className="small muted">POINT {index + 1}</span>
                  <span className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={index === 0}
                      onClick={() => {
                        const items = [...(pointsData.items ?? [])];
                        [items[index - 1], items[index]] = [items[index], items[index - 1]];
                        set({ items });
                      }}
                      aria-label="포인트 위로"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={index === (pointsData.items ?? []).length - 1}
                      onClick={() => {
                        const items = [...(pointsData.items ?? [])];
                        [items[index + 1], items[index]] = [items[index], items[index + 1]];
                        set({ items });
                      }}
                      aria-label="포인트 아래로"
                    >
                      ↓
                    </button>
                  </span>
                </div>
                <input
                  type="text"
                  value={item.title}
                  onChange={(event) => {
                    const items = [...(pointsData.items ?? [])];
                    items[index] = { ...item, title: event.target.value };
                    set({ items });
                  }}
                  placeholder="포인트 제목"
                  data-ndp-field={`items.${index}.title`}
                />
                <textarea
                  value={item.body}
                  onChange={(event) => {
                    const items = [...(pointsData.items ?? [])];
                    items[index] = { ...item, body: event.target.value };
                    set({ items });
                  }}
                  placeholder="설명"
                  data-ndp-field={`items.${index}.body`}
                />
                <input
                  type="text"
                  value={item.tag ?? ""}
                  onChange={(event) => {
                    const items = [...(pointsData.items ?? [])];
                    items[index] = { ...item, tag: event.target.value };
                    set({ items });
                  }}
                  placeholder="라벨 (예: POINT 01)"
                  data-ndp-field={`items.${index}.tag`}
                />
                <select
                  value={item.photoId ?? ""}
                  onChange={(event) => {
                    const items = [...(pointsData.items ?? [])];
                    items[index] = { ...item, photoId: event.target.value || null };
                    set({ items });
                  }}
                  aria-label="포인트 사진"
                >
                  <option value="">사진 없이 글자만</option>
                  {photos.map((photo) => (
                    <option value={photo.id} key={photo.id}>
                      {photo.originalName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ items: (pointsData.items ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ items: [...(pointsData.items ?? []), { title: "", body: "" }] })}
            >
              포인트 추가
            </button>
          </>
        )}

        {block.type === "gallery" && (
          <>
            <Field label="제목">
              <input type="text" value={galleryData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            {(galleryData.items ?? []).map((item, index) => (
              <div className="item-card" key={index}>
                <div className="row between">
                  <span className="small muted">사진 {index + 1}</span>
                  <span className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={index === 0}
                      onClick={() => {
                        const items = [...(galleryData.items ?? [])];
                        [items[index - 1], items[index]] = [items[index], items[index - 1]];
                        set({ items });
                      }}
                      aria-label="사진 위로"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={index === (galleryData.items ?? []).length - 1}
                      onClick={() => {
                        const items = [...(galleryData.items ?? [])];
                        [items[index + 1], items[index]] = [items[index], items[index + 1]];
                        set({ items });
                      }}
                      aria-label="사진 아래로"
                    >
                      ↓
                    </button>
                  </span>
                </div>
                <select
                  value={item.photoId ?? ""}
                  onChange={(event) => {
                    const items = [...(galleryData.items ?? [])];
                    items[index] = { ...item, photoId: event.target.value || null };
                    set({ items });
                  }}
                >
                  <option value="">사진 선택</option>
                  {photos.map((photo) => (
                    <option value={photo.id} key={photo.id}>
                      {photo.originalName}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={item.caption}
                  onChange={(event) => {
                    const items = [...(galleryData.items ?? [])];
                    items[index] = { ...item, caption: event.target.value };
                    set({ items });
                  }}
                  placeholder="사진 설명"
                  data-ndp-field={`items.${index}.caption`}
                />
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ items: (galleryData.items ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ items: [...(galleryData.items ?? []), { photoId: null, caption: "" }] })}
            >
              사진 추가
            </button>
          </>
        )}

        {block.type === "usage" && (
          <>
            <Field label="제목">
              <input type="text" value={usageData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            {(usageData.steps ?? []).map((step, index) => (
              <div className="row" key={index}>
                <span className="small muted">{index + 1}</span>
                <input
                  type="text"
                  value={step}
                  onChange={(event) => {
                    const steps = [...(usageData.steps ?? [])];
                    steps[index] = event.target.value;
                    set({ steps });
                  }}
                  style={{ flex: 1 }}
                  data-ndp-field={`steps.${index}`}
                />
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => set({ steps: (usageData.steps ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-small" onClick={() => set({ steps: [...(usageData.steps ?? []), ""] })}>
              단계 추가
            </button>
            <Field label="강조 문구 (선택)">
              <textarea value={usageData.note ?? ""} onChange={(event) => set({ note: event.target.value })} data-ndp-field="note" />
            </Field>
          </>
        )}

        {block.type === "spec" && (
          <>
            <Field label="제목">
              <input type="text" value={specData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            {(specData.rows ?? []).map((row, index) => (
              <div className="row" key={index}>
                <input
                  type="text"
                  value={row.label}
                  onChange={(event) => {
                    const rows = [...(specData.rows ?? [])];
                    rows[index] = { ...row, label: event.target.value };
                    set({ rows });
                  }}
                  placeholder="항목"
                  style={{ flex: 1 }}
                  data-ndp-field={`rows.${index}.label`}
                />
                <input
                  type="text"
                  value={row.value}
                  onChange={(event) => {
                    const rows = [...(specData.rows ?? [])];
                    rows[index] = { ...row, value: event.target.value };
                    set({ rows });
                  }}
                  placeholder="값"
                  style={{ flex: 2 }}
                  data-testid={`spec-value-${index}`}
                  data-ndp-field={`rows.${index}.value`}
                />
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => set({ rows: (specData.rows ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ rows: [...(specData.rows ?? []), { label: "", value: "" }] })}
              data-testid="add-spec-row"
            >
              스펙 행 추가
            </button>
          </>
        )}

        {block.type === "components" && (
          <>
            <Field label="제목">
              <input type="text" value={componentsData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="구성품 (줄바꿈으로 구분)">
              <textarea
                value={(componentsData.items ?? []).join("\n")}
                onChange={(event) => set({ items: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="items"
              />
            </Field>
            <Field label="주의사항 (줄바꿈으로 구분)">
              <textarea
                value={(componentsData.cautions ?? []).join("\n")}
                onChange={(event) => set({ cautions: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="cautions"
              />
            </Field>
          </>
        )}

        {block.type === "faq" && (
          <>
            <Field label="제목">
              <input type="text" value={faqData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            {(faqData.items ?? []).map((item, index) => (
              <div className="item-card" key={index}>
                <input
                  type="text"
                  value={item.q}
                  onChange={(event) => {
                    const items = [...(faqData.items ?? [])];
                    items[index] = { ...item, q: event.target.value };
                    set({ items });
                  }}
                  placeholder="질문"
                  data-ndp-field={`items.${index}.q`}
                />
                <textarea
                  value={item.a}
                  onChange={(event) => {
                    const items = [...(faqData.items ?? [])];
                    items[index] = { ...item, a: event.target.value };
                    set({ items });
                  }}
                  placeholder="답변"
                  data-ndp-field={`items.${index}.a`}
                />
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ items: (faqData.items ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ items: [...(faqData.items ?? []), { q: "", a: "" }] })}
            >
              문답 추가
            </button>
            <Field label="배송 안내">
              <textarea value={faqData.shipping ?? ""} onChange={(event) => set({ shipping: event.target.value })} data-ndp-field="shipping" />
            </Field>
            <Field label="교환·반품 안내">
              <textarea value={faqData.exchange ?? ""} onChange={(event) => set({ exchange: event.target.value })} data-ndp-field="exchange" />
            </Field>
          </>
        )}
      </div>

      <details>
        <summary className="small muted" style={{ cursor: "pointer" }}>
          스타일
        </summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="row">
            <Field label="배경색">
              <input
                type="color"
                value={String(block.style.backgroundColor)}
                onChange={(event) => onStyleChange({ backgroundColor: event.target.value })}
              />
            </Field>
            <Field label="글자색">
              <input
                type="color"
                value={String(block.style.textColor)}
                onChange={(event) => onStyleChange({ textColor: event.target.value })}
              />
            </Field>
          </div>
          <Field label="여백 (px)">
            <input
              type="number"
              min={0}
              max={160}
              value={block.style.paddingY}
              onChange={(event) => onStyleChange({ paddingY: Number(event.target.value) || 0 })}
            />
          </Field>
          <Field label={`글자 크기 ${Number(block.style.fontScale ?? 1).toFixed(2)}×`}>
            <input
              type="range"
              min={0.7}
              max={1.5}
              step={0.05}
              value={Number(block.style.fontScale ?? 1)}
              onChange={(event) => onStyleChange({ fontScale: Number(event.target.value) })}
              data-testid="font-scale"
            />
          </Field>
          <Field label="정렬">
            <select
              value={block.style.align}
              onChange={(event) => onStyleChange({ align: event.target.value })}
            >
              <option value="left">왼쪽</option>
              <option value="center">가운데</option>
            </select>
          </Field>
        </div>
      </details>

      <div className="stack card" style={{ padding: 14 }}>
        <h3>선택 블록만 AI 수정</h3>
        <p className="small muted">다른 블록과 승인된 사실은 바뀌지 않습니다. 적용 전에 변경안을 먼저 보여 줍니다.</p>
        <div className="row">
          <input
            type="text"
            value={instruction}
            placeholder="예: 첫 제목만 15자 이내로"
            onChange={(event) => setInstruction(event.target.value)}
            style={{ flex: 1 }}
            data-testid="ai-instruction"
          />
          <button
            type="button"
            className="btn btn-small"
            disabled={busy !== null || instruction.trim().length === 0}
            onClick={() => props.onRunAi(instruction.trim())}
            data-testid="run-block-ai"
          >
            {busy === "ai-edit" ? "만드는 중…" : "변경안 만들기"}
          </button>
        </div>

        {proposal && (
          <div className="stack" data-testid="ai-proposal">
            <div className="notice notice-info small">{proposal.summary}</div>
            <div className="small" data-testid="proposal-diff">
              <div className="muted">변경 전: {stringsOf(block.data).join(" / ").slice(0, 240) || "(없음)"}</div>
              <div>변경 후: {stringsOf(proposal.data).join(" / ").slice(0, 240) || "(없음)"}</div>
            </div>
            <pre className="small" style={{ maxHeight: 160, overflow: "auto", background: "#f6f4ef", padding: 10, borderRadius: 8 }}>
              {JSON.stringify(proposal.data, null, 2)}
            </pre>
            <div className="row">
              <button type="button" className="btn btn-small btn-primary" onClick={props.onApplyProposal} data-testid="apply-proposal">
                적용
              </button>
              <button type="button" className="btn btn-small" onClick={props.onCancelProposal} data-testid="cancel-proposal">
                취소
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
