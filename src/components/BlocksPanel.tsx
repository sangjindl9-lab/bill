"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";
import {
  BLOCK_LABEL,
  BLOCK_TYPES,
  type AnyBlock,
  type BlockType,
  type ProjectBundle,
} from "@/lib/domain/types";
import { journeyCoverage, journeyStepFor } from "@/lib/domain/persuasion";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  block: AnyBlock | null;
  draft: Record<string, unknown> | null;
  onChange: (data: Record<string, unknown>) => void;
  onStyleChange: (style: Record<string, unknown>) => void;
  onAction: (action: "up" | "down" | "duplicate" | "hide" | "delete", blockId?: string) => void;
  onBundle: (bundle: ProjectBundle) => void;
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

interface BannerItem {
  id: string;
  name: string;
  position: "top" | "bottom";
  autoAttach: boolean;
  imageUrl: string;
}

/** 보관함의 고정 배너를 클릭 한 번으로 프로젝트 상단/하단에 붙인다. */
function BannerAttachPanel({
  projectId,
  onBundle,
  notify,
}: {
  projectId: string;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
}) {
  const [banners, setBanners] = useState<BannerItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ banners: BannerItem[] }>("/api/banners")
      .then((data) => setBanners(data.banners))
      .catch(() => setBanners([]));
  }, []);

  async function attach(banner: BannerItem, position: "top" | "bottom") {
    setBusy(`${banner.id}-${position}`);
    try {
      const data = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/banners`, {
        method: "POST",
        body: JSON.stringify({ bannerId: banner.id, position }),
      });
      onBundle(data.bundle);
      notify(`'${banner.name}' 배너를 ${position === "top" ? "맨 위" : "맽 아래"}에 붙였습니다.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "배너를 붙이지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  if (banners === null) return null;

  return (
    <div className="card stack" style={{ padding: 14 }} data-testid="banner-attach-panel">
      <div className="row between">
        <h3 style={{ margin: 0 }}>고정 배너</h3>
        <a className="small" href="/banners">
          보관함 관리 →
        </a>
      </div>
      {banners.length === 0 ? (
        <p className="small muted">
          저장한 배너가 없습니다. <a href="/banners">고정 배너</a>에서 이벤트·공지·배송 안내 이미지를 올려 두면 여기서
          바로 붙일 수 있습니다.
        </p>
      ) : (
        banners.map((banner) => (
          <div className="row between" key={banner.id} style={{ gap: 8, flexWrap: "wrap" }} data-testid={`banner-row-${banner.id}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={banner.imageUrl}
              alt={banner.name}
              style={{ width: 84, height: 40, objectFit: "cover", borderRadius: 6, border: "1px solid rgba(0,0,0,0.08)" }}
            />
            <span className="small" style={{ flex: "1 1 120px", minWidth: 100 }}>
              {banner.name}
            </span>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy !== null}
              onClick={() => attach(banner, "top")}
              data-testid={`attach-banner-top-${banner.id}`}
            >
              상단에 첨부
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy !== null}
              onClick={() => attach(banner, "bottom")}
              data-testid={`attach-banner-bottom-${banner.id}`}
            >
              하단에 첨부
            </button>
          </div>
        ))
      )}
    </div>
  );
}

/** 13섹션 설득 흐름에서 지금 블록이 몇 번째 섹션인지, 어떤 섹션이 비었는지 보여 준다. */
function JourneyBanner({ blocks, currentType }: { blocks: AnyBlock[]; currentType: BlockType }) {
  const coverage = journeyCoverage(blocks);
  const current = journeyStepFor(currentType);
  const missing = coverage.filter((item) => !item.present);
  return (
    <div className="card stack" style={{ padding: 12, gap: 6 }} data-testid="journey-banner">
      <div className="row between">
        <strong className="small">13섹션 설득 흐름</strong>
        <span className="small muted">{coverage.length - missing.length}/13 채움</span>
      </div>
      {current ? (
        <p className="small" style={{ margin: 0 }}>
          지금 블록: <strong>{current.step}/13 · {current.label}</strong> — {current.purpose}
        </p>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          이 블록은 13섹션 밖의 보조 섹션(상품 정보·구성품·배송 안내·배너)입니다.
        </p>
      )}
      {missing.length > 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          비어 있음: {missing.map((item) => `${item.step}. ${item.label}`).join(" · ")}
        </p>
      )}
    </div>
  );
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
  const { bundle, block, draft, onChange, onStyleChange, busy, proposal, projectId } = props;
  const [draftOpen, setDraftOpen] = useState(false);
  const [photoIds, setPhotoIds] = useState<string[]>(bundle.photos.map((photo) => photo.id));
  const [includeCandidates, setIncludeCandidates] = useState(false);
  const [maxCost, setMaxCost] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [paletteBusy, setPaletteBusy] = useState(false);

  const palette = bundle.project.palette ?? null;

  async function savePalette(patch: Record<string, string>) {
    setPaletteBusy(true);
    try {
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/theme`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      props.onBundle(response.bundle);
      props.notify("전체 색감을 적용했습니다.");
    } catch (error) {
      props.notify(error instanceof Error ? error.message : "색감을 저장하지 못했습니다.", true);
    } finally {
      setPaletteBusy(false);
    }
  }

  async function resetPalette() {
    setPaletteBusy(true);
    try {
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/theme`, {
        method: "DELETE",
      });
      props.onBundle(response.bundle);
      props.notify("색감을 템플릿 기본값으로 되돌렸습니다.");
    } catch (error) {
      props.notify(error instanceof Error ? error.message : "색감을 되돌리지 못했습니다.", true);
    } finally {
      setPaletteBusy(false);
    }
  }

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
                ? `제공자 ${settings.provider} · 모델 ${settings.model ?? "-"}`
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
        <BannerAttachPanel projectId={props.projectId} onBundle={props.onBundle} notify={props.notify} />

      {draftPanel}
        <p className="small muted">왼쪽에서 블록을 선택하거나 아래에서 블록을 추가하세요.</p>
      </div>
    );
  }

  const heroData = data as { heading?: string; subheading?: string; badge?: string; imagePhotoId?: string | null };
  const hookData = data as { eyebrow?: string; title?: string; body?: string; bullets?: string[]; detailTitle?: string; detailBody?: string };
  const pointsData = data as { title?: string; items?: { title: string; body: string; photoId?: string | null; tag?: string }[] };
  const galleryData = data as { title?: string; kicker?: string; items?: { photoId: string | null; caption: string }[] };
  const usageData = data as { title?: string; steps?: string[]; note?: string };
  const specData = data as { title?: string; rows?: { label: string; value: string }[]; showOptions?: boolean };
  const componentsData = data as { title?: string; items?: string[]; cautions?: string[] };
  const faqData = data as {
    title?: string;
    items?: { q: string; a: string }[];
    shipping?: string;
    exchange?: string;
  };
  const problemData = data as { title?: string; body?: string; causes?: { title: string; body: string }[] };
  const storyData = data as {
    title?: string;
    beforeLabel?: string;
    beforeBody?: string;
    afterLabel?: string;
    afterBody?: string;
    turn?: string;
    photoId?: string | null;
  };
  const proofData = data as {
    title?: string;
    body?: string;
    highlights?: string[];
    quotes?: { quote: string; author: string }[];
  };
  const authorityData = data as { title?: string; body?: string; name?: string; role?: string; points?: string[] };
  const riskData = data as { title?: string; body?: string; items?: { title: string; body: string }[]; note?: string };
  const compareData = data as {
    title?: string;
    beforeLabel?: string;
    afterLabel?: string;
    rows?: { point: string; before: string; after: string }[];
  };
  const filterData = data as {
    title?: string;
    recommendTitle?: string;
    recommend?: string[];
    cautionTitle?: string;
    caution?: string[];
  };
  const ctaData = data as { title?: string; body?: string; buttonLabel?: string; note?: string };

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

      <div className="row" style={{ flexWrap: "wrap", gap: 4 }}>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("up")} data-testid="move-block-up">
          위로
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("down")} data-testid="move-block-down">
          아래로
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("duplicate")} data-testid="duplicate-block">
          복제
        </button>
        <button type="button" className="btn btn-small" onClick={() => props.onAction("hide")} data-testid="toggle-visible">
          {block.visible ? "숨기기" : "보이기"}
        </button>
        <button type="button" className="btn btn-small btn-danger" onClick={() => props.onAction("delete")} data-testid="delete-block">
          삭제
        </button>
      </div>

      <label className="field">
        <span>이 블록 뒤에 새 블록 추가</span>
        <select
          defaultValue=""
          onChange={(event) => {
            if (event.target.value) props.onAddBlock(event.target.value as BlockType);
            event.target.value = "";
          }}
          data-testid="insert-block-after"
        >
          <option value="">블록 종류 선택…</option>
          {BLOCK_TYPES.map((type) => (
            <option value={type} key={type}>
              {BLOCK_LABEL[type]}
            </option>
          ))}
        </select>
      </label>

      {block.recheck && (
        <div className="notice notice-warn small" data-testid="block-recheck-banner">
          재검수 필요: {block.recheckReason}
        </div>
      )}

      <BannerAttachPanel projectId={props.projectId} onBundle={props.onBundle} notify={props.notify} />

      {draftPanel}

      <JourneyBanner blocks={bundle.blocks} currentType={block.type} />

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

        {block.type === "banner" && (
          <>
            <Field label="이미지">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={
                  (block.data as { imagePhotoId?: string | null }).imagePhotoId
                    ? `/api/projects/${props.projectId}/files/photos/${(block.data as { imagePhotoId?: string | null }).imagePhotoId}`
                    : ""
                }
                alt={(block.data as { name?: string }).name ?? "고정 배너"}
                style={{ width: "100%", borderRadius: 8, border: "1px solid rgba(0,0,0,0.08)", display: "block" }}
              />
            </Field>
            <Field label="배너 이름">
              <input
                type="text"
                value={(block.data as { name?: string }).name ?? ""}
                onChange={(event) => set({ name: event.target.value })}
                data-ndp-field="name"
              />
            </Field>
            <Field label="링크 (선택 — 누르면 이동)">
              <input
                type="url"
                value={(block.data as { linkUrl?: string }).linkUrl ?? ""}
                placeholder="https://..."
                onChange={(event) => set({ linkUrl: event.target.value })}
                data-ndp-field="linkUrl"
              />
            </Field>
            <Field label="삽입 위치">
              <select
                value={(block.data as { position?: string }).position ?? "bottom"}
                onChange={(event) => set({ position: event.target.value })}
              >
                <option value="top">상단 고정</option>
                <option value="bottom">하단 고정</option>
              </select>
            </Field>
            <p className="small muted">배너는 페이지 폭에 꽉 차게 나옵니다. 글자는 이미지에 포함되어 있어야 합니다.</p>
          </>
        )}

        {block.type === "gallery" && (
          <>
            <Field label="제목">
              <input type="text" value={galleryData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="영문 배지">
              <input
                type="text"
                value={galleryData.kicker ?? ""}
                onChange={(event) => set({ kicker: event.target.value })}
                data-ndp-field="kicker"
                placeholder="LOOKBOOK · IN USE · DAILY · IN SPACE"
              />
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

        {block.type === "problem" && (
          <>
            <Field label="제목">
              <input type="text" value={problemData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="본문">
              <textarea value={problemData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            <span className="small muted">원인 (01/02/03 으로 번호가 붙습니다)</span>
            {(problemData.causes ?? []).map((cause, index) => (
              <div className="item-card" key={index}>
                <input
                  type="text"
                  value={cause.title}
                  onChange={(event) => {
                    const causes = [...(problemData.causes ?? [])];
                    causes[index] = { ...cause, title: event.target.value };
                    set({ causes });
                  }}
                  placeholder={`원인 0${index + 1}`}
                  data-ndp-field={`causes.${index}.title`}
                />
                <textarea
                  value={cause.body}
                  onChange={(event) => {
                    const causes = [...(problemData.causes ?? [])];
                    causes[index] = { ...cause, body: event.target.value };
                    set({ causes });
                  }}
                  placeholder="설명 (선택)"
                  data-ndp-field={`causes.${index}.body`}
                />
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ causes: (problemData.causes ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ causes: [...(problemData.causes ?? []), { title: "", body: "" }] })}
            >
              원인 추가
            </button>
          </>
        )}

        {block.type === "story" && (
          <>
            <Field label="제목">
              <input type="text" value={storyData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <div className="row">
              <Field label="왼쪽 라벨">
                <input type="text" value={storyData.beforeLabel ?? ""} onChange={(event) => set({ beforeLabel: event.target.value })} data-ndp-field="beforeLabel" />
              </Field>
              <Field label="오른쪽 라벨">
                <input type="text" value={storyData.afterLabel ?? ""} onChange={(event) => set({ afterLabel: event.target.value })} data-ndp-field="afterLabel" />
              </Field>
            </div>
            <Field label="왼쪽 이야기 (전)">
              <textarea value={storyData.beforeBody ?? ""} onChange={(event) => set({ beforeBody: event.target.value })} data-ndp-field="beforeBody" />
            </Field>
            <Field label="오른쪽 이야기 (후)">
              <textarea value={storyData.afterBody ?? ""} onChange={(event) => set({ afterBody: event.target.value })} data-ndp-field="afterBody" />
            </Field>
            <Field label="전환 한 줄">
              <input type="text" value={storyData.turn ?? ""} onChange={(event) => set({ turn: event.target.value })} data-ndp-field="turn" />
            </Field>
            <Field label="곁들일 사진 (선택)">
              <select value={storyData.photoId ?? ""} onChange={(event) => set({ photoId: event.target.value || null })} data-ndp-field="photoId">
                <option value="">사진 없음</option>
                {photos.map((photo) => (
                  <option value={photo.id} key={photo.id}>
                    {photo.originalName}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}

        {block.type === "proof" && (
          <>
            <Field label="제목">
              <input type="text" value={proofData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="본문">
              <textarea value={proofData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            <Field label="확인 포인트 (줄바꿈으로 구분 · 사진에서 확인되는 것만)">
              <textarea
                value={(proofData.highlights ?? []).join("\n")}
                onChange={(event) => set({ highlights: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="highlights"
              />
            </Field>
            <span className="small muted">실제 후기 — 직접 확인한 후기만 넣어 주세요. 비워 두면 페이지에 나오지 않습니다.</span>
            {(proofData.quotes ?? []).map((quote, index) => (
              <div className="item-card" key={index}>
                <textarea
                  value={quote.quote}
                  onChange={(event) => {
                    const quotes = [...(proofData.quotes ?? [])];
                    quotes[index] = { ...quote, quote: event.target.value };
                    set({ quotes });
                  }}
                  placeholder="후기 내용"
                  data-ndp-field={`quotes.${index}.quote`}
                />
                <input
                  type="text"
                  value={quote.author}
                  onChange={(event) => {
                    const quotes = [...(proofData.quotes ?? [])];
                    quotes[index] = { ...quote, author: event.target.value };
                    set({ quotes });
                  }}
                  placeholder="작성자 표기 (예: 구매자 A)"
                  data-ndp-field={`quotes.${index}.author`}
                />
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ quotes: (proofData.quotes ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ quotes: [...(proofData.quotes ?? []), { quote: "", author: "" }] })}
            >
              후기 추가
            </button>
          </>
        )}

        {block.type === "authority" && (
          <>
            <Field label="제목">
              <input type="text" value={authorityData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="본문">
              <textarea value={authorityData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            <div className="row">
              <Field label="이름·브랜드">
                <input type="text" value={authorityData.name ?? ""} onChange={(event) => set({ name: event.target.value })} data-ndp-field="name" />
              </Field>
              <Field label="역할·한 줄 소개">
                <input type="text" value={authorityData.role ?? ""} onChange={(event) => set({ role: event.target.value })} data-ndp-field="role" />
              </Field>
            </div>
            <Field label="기준 (줄바꿈으로 구분)">
              <textarea
                value={(authorityData.points ?? []).join("\n")}
                onChange={(event) => set({ points: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="points"
              />
            </Field>
          </>
        )}

        {block.type === "risk" && (
          <>
            <Field label="제목">
              <input type="text" value={riskData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="본문">
              <textarea value={riskData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            {(riskData.items ?? []).map((item, index) => (
              <div className="item-card" key={index}>
                <input
                  type="text"
                  value={item.title}
                  onChange={(event) => {
                    const items = [...(riskData.items ?? [])];
                    items[index] = { ...item, title: event.target.value };
                    set({ items });
                  }}
                  placeholder="항목 (예: 배송 안내)"
                  data-ndp-field={`items.${index}.title`}
                />
                <textarea
                  value={item.body}
                  onChange={(event) => {
                    const items = [...(riskData.items ?? [])];
                    items[index] = { ...item, body: event.target.value };
                    set({ items });
                  }}
                  placeholder="안내 문장"
                  data-ndp-field={`items.${index}.body`}
                />
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ items: (riskData.items ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ items: [...(riskData.items ?? []), { title: "", body: "" }] })}
            >
              항목 추가
            </button>
            <Field label="마무리 한 줄">
              <input type="text" value={riskData.note ?? ""} onChange={(event) => set({ note: event.target.value })} data-ndp-field="note" />
            </Field>
          </>
        )}

        {block.type === "compare" && (
          <>
            <Field label="제목">
              <input type="text" value={compareData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <div className="row">
              <Field label="왼쪽 열 (흔히 겪는 경우)">
                <input type="text" value={compareData.beforeLabel ?? ""} onChange={(event) => set({ beforeLabel: event.target.value })} data-ndp-field="beforeLabel" />
              </Field>
              <Field label="오른쪽 열 (이 제품)">
                <input type="text" value={compareData.afterLabel ?? ""} onChange={(event) => set({ afterLabel: event.target.value })} data-ndp-field="afterLabel" />
              </Field>
            </div>
            {(compareData.rows ?? []).map((row, index) => (
              <div className="item-card" key={index}>
                <input
                  type="text"
                  value={row.point}
                  onChange={(event) => {
                    const rows = [...(compareData.rows ?? [])];
                    rows[index] = { ...row, point: event.target.value };
                    set({ rows });
                  }}
                  placeholder="비교 항목"
                  data-ndp-field={`rows.${index}.point`}
                />
                <div className="row">
                  <input
                    type="text"
                    value={row.before}
                    onChange={(event) => {
                      const rows = [...(compareData.rows ?? [])];
                      rows[index] = { ...row, before: event.target.value };
                      set({ rows });
                    }}
                    placeholder="흔히 겪는 경우"
                    data-ndp-field={`rows.${index}.before`}
                  />
                  <input
                    type="text"
                    value={row.after}
                    onChange={(event) => {
                      const rows = [...(compareData.rows ?? [])];
                      rows[index] = { ...row, after: event.target.value };
                      set({ rows });
                    }}
                    placeholder="이 제품"
                    data-ndp-field={`rows.${index}.after`}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => set({ rows: (compareData.rows ?? []).filter((_, i) => i !== index) })}
                >
                  삭제
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ rows: [...(compareData.rows ?? []), { point: "", before: "", after: "" }] })}
            >
              비교 항목 추가
            </button>
          </>
        )}

        {block.type === "filter" && (
          <>
            <Field label="제목">
              <input type="text" value={filterData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="추천 제목">
              <input type="text" value={filterData.recommendTitle ?? ""} onChange={(event) => set({ recommendTitle: event.target.value })} data-ndp-field="recommendTitle" />
            </Field>
            <Field label="이런 분께 맞아요 (줄바꿈으로 구분)">
              <textarea
                value={(filterData.recommend ?? []).join("\n")}
                onChange={(event) => set({ recommend: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="recommend"
              />
            </Field>
            <Field label="천천히 보실 제목">
              <input type="text" value={filterData.cautionTitle ?? ""} onChange={(event) => set({ cautionTitle: event.target.value })} data-ndp-field="cautionTitle" />
            </Field>
            <Field label="이런 분은 천천히 보세요 (줄바꿈으로 구분)">
              <textarea
                value={(filterData.caution ?? []).join("\n")}
                onChange={(event) => set({ caution: event.target.value.split("\n").filter((line) => line.trim()) })}
                data-ndp-field="caution"
              />
            </Field>
          </>
        )}

        {block.type === "cta" && (
          <>
            <Field label="제목">
              <input type="text" value={ctaData.title ?? ""} onChange={(event) => set({ title: event.target.value })} data-ndp-field="title" />
            </Field>
            <Field label="본문">
              <textarea value={ctaData.body ?? ""} onChange={(event) => set({ body: event.target.value })} data-ndp-field="body" />
            </Field>
            <Field label="버튼 문구">
              <input type="text" value={ctaData.buttonLabel ?? ""} onChange={(event) => set({ buttonLabel: event.target.value })} data-ndp-field="buttonLabel" />
            </Field>
            <Field label="아래 안내 (선택)">
              <input type="text" value={ctaData.note ?? ""} onChange={(event) => set({ note: event.target.value })} data-ndp-field="note" />
            </Field>
          </>
        )}
      </div>

      <details>
        <summary className="small muted" style={{ cursor: "pointer" }}>
          스타일·배치 (이 블록)
        </summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="row">
            <Field label="배경색">
              <input
                type="color"
                value={String(block.style.backgroundColor)}
                onChange={(event) => onStyleChange({ backgroundColor: event.target.value })}
                data-testid="style-bg"
              />
            </Field>
            <Field label="글자색">
              <input
                type="color"
                value={String(block.style.textColor)}
                onChange={(event) => onStyleChange({ textColor: event.target.value })}
                data-testid="style-text"
              />
            </Field>
            <Field label="포인트색">
              <input
                type="color"
                value={String(block.style.accentColor)}
                onChange={(event) => onStyleChange({ accentColor: event.target.value })}
              />
            </Field>
          </div>

          <Field label="정렬">
            <div className="row" style={{ gap: 4 }}>
              {([
                ["left", "왼쪽"],
                ["center", "가운데"],
                ["right", "오른쪽"],
              ] as const).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className={`btn btn-small ${block.style.align === value ? "btn-primary" : ""}`}
                  onClick={() => onStyleChange({ align: value })}
                  data-testid={`style-align-${value}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>

          <Field label="여백">
            <div className="row" style={{ gap: 4 }}>
              {([
                [24, "좁게"],
                [48, "보통"],
                [80, "넓게"],
              ] as const).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className={`btn btn-small ${Number(block.style.paddingY) === value ? "btn-primary" : ""}`}
                  onClick={() => onStyleChange({ paddingY: value })}
                  data-testid={`style-padding-${value}`}
                >
                  {label}
                </button>
              ))}
            </div>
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
            <div className="row" style={{ gap: 4 }}>
              {([
                [0.9, "작게"],
                [1, "기본"],
                [1.15, "크게"],
                [1.3, "아주 크게"],
              ] as const).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className={`btn btn-small ${Math.abs(Number(block.style.fontScale ?? 1) - value) < 0.001 ? "btn-primary" : ""}`}
                  onClick={() => onStyleChange({ fontScale: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>

          {block.type === "hero" && (
            <Field label="사진 배치">
              <div className="row" style={{ gap: 4 }}>
                <button
                  type="button"
                  className={`btn btn-small ${(block.style.imageLayout ?? "cover") === "cover" ? "btn-primary" : ""}`}
                  onClick={() => onStyleChange({ imageLayout: "cover" })}
                  data-testid="style-image-cover"
                >
                  전체폭
                </button>
                <button
                  type="button"
                  className={`btn btn-small ${block.style.imageLayout === "card" ? "btn-primary" : ""}`}
                  onClick={() => onStyleChange({ imageLayout: "card" })}
                  data-testid="style-image-card"
                >
                  카드형
                </button>
              </div>
              <span className="small muted">사진 둥글기</span>
              <input
                type="range"
                min={0}
                max={48}
                step={2}
                value={Number(block.style.imageRadius ?? 0)}
                onChange={(event) => onStyleChange({ imageRadius: Number(event.target.value) })}
                data-testid="style-image-radius"
              />
            </Field>
          )}
        </div>
      </details>

      <details>
        <summary className="small muted" style={{ cursor: "pointer" }}>
          전체 색감 (AI 없이 직접)
        </summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <p className="small muted" style={{ margin: 0 }}>
            상세페이지 전체 팔레트를 바꿉니다. 프리셋을 누르면 바로 적용됩니다.
          </p>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {[
              { label: "다크 네이비 + 골드", patch: { primary: "#1B2A4A", accent: "#C8A165", background: "#0F1420", text: "#F3F1EA" } },
              { label: "따뜻한 아이보리", patch: { primary: "#6B5842", accent: "#B08654", background: "#F6F1E7", text: "#2A241C" } },
              { label: "깔끔한 화이트", patch: { primary: "#1F1F1F", accent: "#C0392B", background: "#FFFFFF", text: "#161616" } },
              { label: "민트 + 그레이", patch: { primary: "#1F5B4E", accent: "#7FD1B9", background: "#F2F8F5", text: "#1C2B26" } },
            ].map((preset) => (
              <button
                type="button"
                key={preset.label}
                className="chip chip-draft"
                onClick={() => void savePalette(preset.patch)}
                disabled={paletteBusy}
                data-testid={`palette-preset-${preset.label}`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="row">
            {([
              ["primary", "메인"],
              ["accent", "포인트"],
              ["background", "배경"],
              ["text", "글자"],
            ] as const).map(([key, label]) => (
              <Field label={label} key={key}>
                <input
                  type="color"
                  value={palette ? palette[key] : "#ffffff"}
                  onChange={(event) =>
                    void savePalette({
                      primary: palette?.primary ?? "#2563eb",
                      accent: palette?.accent ?? "#2563eb",
                      background: palette?.background ?? "#f8fafc",
                      text: palette?.text ?? "#22201c",
                      [key]: event.target.value,
                    })
                  }
                  disabled={paletteBusy}
                  data-testid={`palette-${key}`}
                />
              </Field>
            ))}
          </div>
          {palette && (
            <button
              type="button"
              className="btn btn-small"
              onClick={() => void resetPalette()}
              disabled={paletteBusy}
              data-testid="palette-reset"
            >
              템플릿 기본 색으로
            </button>
          )}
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
            <pre className="small" style={{ maxHeight: 160, overflow: "auto", background: "#f8fafc", padding: 10, borderRadius: 8 }}>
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
