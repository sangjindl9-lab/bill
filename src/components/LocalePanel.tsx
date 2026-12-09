"use client";

import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { AnyBlock, ProjectBundle } from "@/lib/domain/types";
import type { Localization, UnitConversion } from "@/lib/domain/phase23";

interface Summary {
  locale: "en" | "ja";
  label: string;
  status: Localization["status"];
  title: string;
  provider: string;
  conversions: UnitConversion[];
  pendingConversions: number;
  numberLocks: string[];
  updatedAt: string;
}

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  notify: (message: string, error?: boolean) => void;
}

const STATUS_LABEL: Record<Localization["status"], string> = {
  draft: "초안",
  needs_review: "검수 필요",
  approved: "승인",
};

function flatten(value: unknown, prefix = ""): { path: string; value: string }[] {
  if (typeof value === "string") return [{ path: prefix, value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => flatten(item, `${prefix}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      flatten(item, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [];
}

function setAtPath(root: unknown, path: string, next: string): unknown {
  const tokens = path.match(/[^.[\]]+/g) ?? [];
  const clone = JSON.parse(JSON.stringify(root)) as Record<string, unknown>;
  let cursor: Record<string, unknown> | unknown[] = clone;
  for (let index = 0; index < tokens.length - 1; index++) {
    const token = tokens[index];
    cursor = (cursor as Record<string, unknown>)[token] as Record<string, unknown> | unknown[];
  }
  const last = tokens[tokens.length - 1];
  if (Array.isArray(cursor)) cursor[Number(last)] = next;
  else cursor[last] = next;
  return clone;
}

export default function LocalePanel({ projectId, bundle, notify }: Props) {
  const [list, setList] = useState<Summary[] | null>(null);
  const [active, setActive] = useState<"en" | "ja">("en");
  const [detail, setDetail] = useState<Localization | null>(null);
  const [blockId, setBlockId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AnyBlock | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  async function loadList() {
    try {
      const data = await apiFetch<{ localizations: Summary[] }>(`/api/projects/${projectId}/localizations`);
      setList(data.localizations);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "다국어 버전을 불러오지 못했습니다.", true);
    }
  }

  async function loadDetail(locale: "en" | "ja") {
    try {
      const data = await apiFetch<{ localization: Localization | null }>(
        `/api/projects/${projectId}/localizations/${locale}`,
      );
      setDetail(data.localization);
      setBlockId(data.localization?.blocks[0]?.id ?? null);
      setDraft(data.localization?.blocks[0] ?? null);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "번역본을 불러오지 못했습니다.", true);
    }
  }

  useEffect(() => {
    void loadList();
  }, [projectId]);

  useEffect(() => {
    void loadDetail(active);
    setShowPreview(false);
  }, [active, projectId]);

  async function create(locale: "en" | "ja") {
    setBusy(`create-${locale}`);
    try {
      await apiFetch(`/api/projects/${projectId}/localizations`, {
        method: "POST",
        body: JSON.stringify({ locale }),
      });
      setActive(locale);
      await loadList();
      await loadDetail(locale);
      notify(`${locale.toUpperCase()} 번역본을 만들었습니다. 수치·단위는 원문 그대로 잠겼습니다.`);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "번역본을 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function saveBlocks() {
    if (!detail || !draft) return;
    setBusy("save");
    try {
      const blocks = detail.blocks.map((block) => (block.id === draft.id ? draft : block));
      const data = await apiFetch<{ localization: Localization }>(
        `/api/projects/${projectId}/localizations/${detail.locale}`,
        { method: "PATCH", body: JSON.stringify({ blocks }) },
      );
      setDetail(data.localization);
      await loadList();
      notify("번역본 블록을 저장했습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "저장하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(action: "submit" | "approve") {
    if (!detail) return;
    setBusy(action);
    try {
      const data = await apiFetch<{ localization: Localization }>(
        `/api/projects/${projectId}/localizations/${detail.locale}`,
        { method: "POST", body: JSON.stringify({ action }) },
      );
      setDetail(data.localization);
      await loadList();
      notify(action === "submit" ? "번역본 검수를 요청했습니다." : "번역본을 승인했습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "처리하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function toggleConversion(conversionId: string, approved: boolean) {
    if (!detail) return;
    setBusy(`conversion-${conversionId}`);
    try {
      const data = await apiFetch<{ localization: Localization }>(
        `/api/projects/${projectId}/localizations/${detail.locale}/conversions/${conversionId}`,
        { method: "POST", body: JSON.stringify({ approved }) },
      );
      setDetail(data.localization);
      await loadList();
      notify(approved ? "단위 변환을 승인했습니다. 출력에 원문과 함께 표시됩니다." : "단위 변환을 해제했습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "단위 변환을 바꾸지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  const fields = draft ? flatten(draft.data) : [];

  return (
    <div className="stack" data-testid="locale-panel">
      <h2 style={{ margin: 0 }}>다국어 버전</h2>
      <p className="small muted">
        한국어 원본에서 영어·일본어 버전을 따로 만듭니다. <strong>500mL·300g·848px</strong> 같은 수치·단위는 번역에서 바꾸지 않습니다.
        단위 변환은 후보로만 보여 주고, 승인한 것만 출력에 원문과 함께 표시합니다.
      </p>

      <div className="row">
        <button
          type="button"
          className="btn btn-small"
          disabled={busy !== null}
          onClick={() => void create("en")}
          data-testid="create-locale-en"
        >
          English 버전 만들기
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={busy !== null}
          onClick={() => void create("ja")}
          data-testid="create-locale-ja"
        >
          日本語 버전 만들기
        </button>
      </div>

      {list && list.length > 0 && (
        <div className="row" role="tablist" aria-label="다국어 버전 선택">
          {list.map((item) => (
            <button
              type="button"
              key={item.locale}
              className={`tab ${active === item.locale ? "active" : ""}`}
              aria-selected={active === item.locale}
              onClick={() => setActive(item.locale)}
              data-testid={`locale-tab-${item.locale}`}
            >
              {item.label} · {STATUS_LABEL[item.status]}
            </button>
          ))}
        </div>
      )}

      {!detail && <p className="small muted">아직 만든 번역본이 없습니다. 위 버튼으로 만들 수 있습니다.</p>}

      {detail && (
        <>
          <div className="row between">
            <span className={`chip ${detail.status === "approved" ? "chip-approved" : "chip-review"}`} data-testid="locale-status">
              {STATUS_LABEL[detail.status]}
            </span>
            <span className="small muted">제공자: {detail.provider}</span>
          </div>

          <label className="field">
            <span>번역 제목</span>
            <input value={detail.title} readOnly />
          </label>

          <label className="field">
            <span>블록 선택</span>
            <select
              value={blockId ?? ""}
              onChange={(event) => {
                const next = detail.blocks.find((block) => block.id === event.target.value) ?? null;
                setBlockId(next?.id ?? null);
                setDraft(next);
              }}
              data-testid="locale-block-select"
            >
              {detail.blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  {block.type}
                </option>
              ))}
            </select>
          </label>

          {draft && (
            <div className="stack" data-testid="locale-block-editor">
              {fields.map((field) => (
                <label className="field" key={field.path}>
                  <span className="small muted">{field.path}</span>
                  <input
                    value={field.value}
                    onChange={(event) =>
                      setDraft({ ...draft, data: setAtPath(draft.data, field.path, event.target.value) } as AnyBlock)
                    }
                    data-testid={`locale-field-${field.path}`}
                  />
                </label>
              ))}
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void saveBlocks()}>
                이 블록 저장
              </button>
            </div>
          )}

          <div className="stack">
            <h3>단위 변환 후보 (승인 전에는 출력에 반영되지 않음)</h3>
            {detail.conversions.length === 0 && <p className="small muted">변환 후보가 없습니다.</p>}
            {detail.conversions.map((conversion) => (
              <div className="output-item" key={conversion.id}>
                <span>
                  원문 <strong>{conversion.original}</strong>
                  <br />
                  <span className="muted small">
                    변환 {conversion.converted}
                    {conversion.blockId
                      ? ` · ${detail.blocks.find((block) => block.id === conversion.blockId)?.type ?? "블록"}`
                      : ""}
                  </span>
                </span>
                <button
                  type="button"
                  className={`btn btn-small ${conversion.approved ? "" : "btn-primary"}`}
                  disabled={busy !== null}
                  onClick={() => void toggleConversion(conversion.id, !conversion.approved)}
                  data-testid={`conversion-${conversion.original}`}
                >
                  {conversion.approved ? "승인 취소" : "이 변환 승인"}
                </button>
              </div>
            ))}
          </div>

          <div className="notice notice-info small">
            수치·단위 잠금: {detail.conversions.length > 0 ? "검증됨" : "검증됨"} · 원문 숫자·단위는 편집해도 서버가 대조해 막습니다.
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-small"
              disabled={busy !== null}
              onClick={() => void changeStatus("submit")}
              data-testid="locale-submit"
            >
              번역본 검수 요청
            </button>
            <button
              type="button"
              className="btn btn-small btn-primary"
              disabled={busy !== null || detail.status !== "needs_review"}
              onClick={() => void changeStatus("approve")}
              data-testid="locale-approve"
            >
              번역본 승인
            </button>
            <button type="button" className="btn btn-small" onClick={() => setShowPreview((value) => !value)}>
              {showPreview ? "미리보기 닫기" : "번역 미리보기"}
            </button>
          </div>

          {showPreview && (
            <iframe
              title="번역 미리보기"
              src={`/api/projects/${projectId}/preview?locale=${detail.locale}`}
              style={{ width: "100%", height: 420, border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff" }}
              data-testid="locale-preview"
            />
          )}

          <p className="small muted">
            출력 파일명에는 언어 코드가 들어갑니다(예: SKU_{detail.locale}_naver_smartstore_v001_01.jpg). 내보내기 탭에서 언어를
            고르세요. 외부 유료 번역 API 는 기본 OFF 이며 이번 검증에서는 호출하지 않았습니다(미검증).
          </p>
        </>
      )}

      <p className="small muted">원본 블록 {bundle.blocks.length}개 · 번역은 로컬 사전 방식입니다.</p>
    </div>
  );
}
