"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch, newIdempotencyKey } from "@/lib/client/api";
import {
  AI_CUT_LABEL,
  PHOTO_ROLE_LABEL,
  BLOCK_LABEL,
  BLOCK_TYPES,
  PROJECT_STATUS_LABEL,
  type AnyBlock,
  type BlockType,
  type ProjectBundle,
  type ReviewIssue,
} from "@/lib/domain/types";
import { journeyStepFor } from "@/lib/domain/persuasion";
import FactsPanel from "./FactsPanel";
import PhotosPanel from "./PhotosPanel";
import ReviewPanel from "./ReviewPanel";
import ExportPanel from "./ExportPanel";
import BlocksPanel from "./BlocksPanel";
import LocalePanel from "./LocalePanel";
import PublishPanel from "./PublishPanel";
import GeneratePanel from "./GeneratePanel";
import ChatPanel from "./ChatPanel";

type Tab = "generate" | "photos" | "facts" | "blocks" | "chat" | "review" | "locale" | "publish" | "export";

/** 평소 화면에 보이는 4개 핵심 동선 */
const PRIMARY_TABS: { id: Tab; label: string }[] = [
  { id: "chat", label: "✨ AI 명령" },
  { id: "blocks", label: "✏️ 직접 편집" },
  { id: "photos", label: "🖼️ 사진·색감" },
  { id: "export", label: "📤 내보내기" },
];

/** 더보기 안에 접어 두는 부가 기능 */
const SECONDARY_TABS: { id: Tab; label: string }[] = [
  { id: "generate", label: "AI 생성 다시" },
  { id: "facts", label: "상품 정보" },
  { id: "review", label: "확인할 정보" },
  { id: "locale", label: "다국어" },
  { id: "publish", label: "게시" },
];

const TAB_LABEL = Object.fromEntries(
  [...PRIMARY_TABS, ...SECONDARY_TABS].map((item) => [item.id, item.label]),
) as Record<Tab, string>;

/** 모바일 하단 화면 전환 — 한 번에 한 화면만 보여 준다. */
type MobileView = "preview" | "list" | "panel";

const STATUS_CLASS: Record<string, string> = {
  draft: "chip chip-draft",
  needs_review: "chip chip-review",
  approved: "chip chip-approved",
  downloaded: "chip chip-downloaded",
};

export interface ToastState {
  message: string;
  error?: boolean;
}

/** "items.0.title" 같은 경로에 값을 넣는다. 미리보기 더블클릭 인라인 편집에서 쓴다. */
function withFieldValue(data: Record<string, unknown>, path: string, value: string): Record<string, unknown> {
  const parts = path.split(".");
  const clone = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  let node: unknown = clone;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    if (Array.isArray(node)) node = node[Number(key)];
    else if (node && typeof node === "object") node = (node as Record<string, unknown>)[key];
    else return clone;
    if (node === undefined || node === null) return clone;
  }
  const lastKey = parts[parts.length - 1];
  if (Array.isArray(node)) node[Number(lastKey)] = value;
  else if (node && typeof node === "object") (node as Record<string, unknown>)[lastKey] = value;
  return clone;
}

export default function Editor({ projectId }: { projectId: string }) {
  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("generate");
  const [mobileView, setMobileView] = useState<MobileView>("preview");
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [autoGenerate, setAutoGenerate] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [blockDraft, setBlockDraft] = useState<Record<string, unknown> | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewHeight, setPreviewHeight] = useState(1600);
  const [frameReady, setFrameReady] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ field: string | null; blockId: string; at: number } | null>(null);
  const [scale, setScale] = useState(1);
  const [title, setTitle] = useState("");
  const [actor, setActor] = useState<{ role: string; name: string; owner: boolean } | null>(null);
  const [proposal, setProposal] = useState<{
    blockId: string;
    summary: string;
    data: Record<string, unknown>;
  } | null>(null);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingData = useRef<Record<string, unknown> | null>(null);
  const savedData = useRef<Record<string, Record<string, unknown>>>({});
  const history = useRef<{ blockId: string; before: Record<string, unknown>; after: Record<string, unknown> }[]>([]);
  const future = useRef<typeof history.current>([]);
  const previewWrap = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const previewObserver = useRef<ResizeObserver | null>(null);

  /**
   * 미리보기 본문 높이를 잰다.
   * iframe 이 display:none 인 화면(모바일 패널·블록 화면)에서는 0 이 나오므로,
   * 그런 값은 버리고 마지막으로 잰 높이를 지킨다. 본문(#ndp-page) 높이를 재서
   * iframe 자기 화면 높이에 끌려가지 않게 한다.
   */
  const measurePreview = useCallback(() => {
    const frame = iframeRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc?.documentElement) return;
    const page = doc.getElementById("ndp-page");
    const height = page ? Math.round(page.getBoundingClientRect().height) : doc.documentElement.scrollHeight;
    if (!Number.isFinite(height) || height < 80) return;
    setPreviewHeight(height + 8);
  }, []);

  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
    setTimeout(() => setToast(null), error ? 6000 : 3200);
  }, []);

  /** 모바일: 화면(미리보기·블록 목록·편집 패널)을 통째로 전환하고 바로 눈앞에 오게 한다. */
  const switchView = useCallback((view: MobileView) => {
    setMobileView(view);
    setMobileMoreOpen(false);
    setMoreOpen(false);
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        document.querySelector(".editor-grid")?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    }
  }, []);

  /** 하단 스위처에서 패널 탭을 고른다 (모바일·데스크톱 공용) */
  const openPanelTab = useCallback(
    (next: Tab) => {
      if ((next === "blocks" || next === "chat") && !selectedBlockId && bundle?.blocks[0]) {
        setSelectedBlockId(bundle.blocks[0].id);
      }
      setTab(next);
      setMoreOpen(false);
      switchView("panel");
    },
    [bundle, selectedBlockId, switchView],
  );

  const applyBundle = useCallback((next: ProjectBundle) => {
    setBundle(next);
    setPreviewKey((key) => key + 1);
    setTitle(next.project.title);
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`);
      setBundle(data);
      setTitle(data.project.title);
      setLoadError(null);
      setSelectedBlockId((current) => current ?? data.blocks[0]?.id ?? null);
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : "프로젝트를 불러오지 못했습니다.");
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("auto") === "1") {
      setAutoGenerate(true);
      // 업로드 직후에는 생성 진행 상황이 바로 보이게 한다.
      setTab("generate");
      setMobileView("panel");
    }
  }, []);

  useEffect(() => {
    apiFetch<{ actor: { role: string; name: string; owner: boolean } }>("/api/team")
      .then((data) => setActor(data.actor))
      .catch(() => setActor(null));
  }, []);

  const selectedBlock = useMemo(
    () => bundle?.blocks.find((block) => block.id === selectedBlockId) ?? null,
    [bundle, selectedBlockId],
  );

  useEffect(() => {
    if (!selectedBlock) {
      setBlockDraft(null);
      return;
    }
    const copy = JSON.parse(JSON.stringify(selectedBlock.data)) as Record<string, unknown>;
    setBlockDraft(copy);
    savedData.current[selectedBlock.id] = copy;
    setProposal(null);
  }, [selectedBlockId, selectedBlock?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 모바일에서 패널을 보는 동안 미리보기는 display:none 이라 높이를 잴 수 없다.
  // 다시 미리보기로 돌아오면 높이를 다시 재고 맨 위부터 보여 준다.
  useEffect(() => {
    if (mobileView !== "preview") return;
    const timer = window.setTimeout(() => {
      measurePreview();
      if (previewWrap.current) previewWrap.current.scrollTop = 0;
    }, 80);
    return () => window.clearTimeout(timer);
  }, [mobileView, previewKey, measurePreview]);

  useEffect(() => () => previewObserver.current?.disconnect(), []);

  // 미리보기 배율 계산
  useEffect(() => {
    const element = previewWrap.current;
    if (!element || !bundle) return;
    const update = () => {
      const available = element.clientWidth - 20;
      setScale(Math.min(1, Math.max(0.2, available / bundle.channel.width)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bundle?.channel.width, bundle]);

  // Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      event.preventDefault();
      if (event.shiftKey) void redo();
      else void undo();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  // 미리보기에서 문구를 클릭하면 그 블록의 편집칸으로 바로 이동한다.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { source?: string; type?: string; blockId?: string | null; field?: string | null; value?: string } | null;
      if (!data || data.source !== "ndp-preview") return;
      if (data.type === "inline-edit" && data.blockId && data.field) {
        const block = bundle?.blocks.find((item) => item.id === data.blockId);
        if (!block) return;
        const next = withFieldValue(block.data as Record<string, unknown>, data.field, data.value ?? "");
        setSelectedBlockId(block.id);
        setBlockDraft(next);
        savedData.current[block.id] = next;
        void saveBlockData(block.id, next);
        return;
      }
      if (data.type !== "select-block" || !data.blockId) return;
      setSelectedBlockId(data.blockId);
      setTab("blocks");
      setMobileView("panel");
      setMobileMoreOpen(false);
      setFocusRequest({ field: data.field ?? null, blockId: data.blockId, at: Date.now() });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [bundle]); // eslint-disable-line react-hooks/exhaustive-deps

  // 선택한 블록을 미리보기에서 강조한다.
  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame?.contentWindow) return;
    frame.contentWindow.postMessage({ type: "ndp:highlight", blockId: selectedBlockId }, "*");
  }, [selectedBlockId, frameReady]);

  // 클릭한 문구의 입력칸에 포커스를 준다.
  useEffect(() => {
    if (!focusRequest || tab !== "blocks") return;
    const timer = setTimeout(() => {
      const editor = document.querySelector('[data-testid="block-editor"]');
      if (!editor) return;
      editor.scrollIntoView({ block: "nearest", behavior: "smooth" });
      const field = focusRequest.field;
      const exact = field ? `[data-ndp-field="${field.replace(/"/g, '\\"')}"]` : null;
      const base = field ? field.split(".")[0] : null;
      const loose = base ? `[data-ndp-field="${base.replace(/"/g, '\\"')}"]` : null;
      const target =
        (exact ? editor.querySelector<HTMLElement>(exact) : null) ??
        (loose ? editor.querySelector<HTMLElement>(loose) : null) ??
        editor.querySelector<HTMLElement>("input, textarea, select");
      target?.focus();
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        target.setSelectionRange(target.value.length, target.value.length);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [focusRequest, tab]);

  function openTextEditor() {
    if (!bundle) return;
    if (!selectedBlockId) setSelectedBlockId(bundle.blocks[0]?.id ?? null);
    setTab("blocks");
    switchView("panel");
    setFocusRequest({ field: null, blockId: selectedBlockId ?? bundle.blocks[0]?.id ?? "", at: Date.now() });
  }

  async function saveBlockData(blockId: string, data: Record<string, unknown>): Promise<boolean> {
    try {
      const response = await apiFetch<{ block: AnyBlock; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/blocks/${blockId}`,
        { method: "PATCH", body: JSON.stringify({ data }) },
      );
      setBundle(response.bundle);
      setPreviewKey((key) => key + 1);
      setSaveState("saved");
      return true;
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "저장하지 못했습니다.", true);
      setSaveState("idle");
      return false;
    }
  }

  const scheduleSave = useCallback(
    (data: Record<string, unknown>) => {
      if (!selectedBlockId) return;
      setSaveState("saving");
      pendingData.current = data;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const blockId = selectedBlockId;
      saveTimer.current = setTimeout(async () => {
        const value = pendingData.current;
        if (!value) return;
        const ok = await saveBlockData(blockId, value);
        if (!ok) return;
        const before = savedData.current[blockId];
        if (before && JSON.stringify(before) !== JSON.stringify(value)) {
          history.current.push({ blockId, before, after: value });
          future.current = [];
        }
        savedData.current[blockId] = value;
        setSaveState("saved");
        setTimeout(() => setSaveState((state) => (state === "saved" ? "idle" : state)), 1800);
      }, 450);
    },
    [selectedBlockId, projectId], // eslint-disable-line react-hooks/exhaustive-deps
  );

  function updateBlockData(data: Record<string, unknown>) {
    setBlockDraft(data);
    scheduleSave(data);
  }

  async function updateBlockStyle(style: Record<string, unknown>) {
    if (!selectedBlockId) return;
    try {
      const response = await apiFetch<{ block: AnyBlock; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/blocks/${selectedBlockId}`,
        { method: "PATCH", body: JSON.stringify({ style }) },
      );
      applyBundle(response.bundle);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "스타일을 저장하지 못했습니다.", true);
    }
  }

  async function undo() {
    const entry = history.current.pop();
    if (!entry) return;
    future.current.push(entry);
    setSelectedBlockId(entry.blockId);
    setBlockDraft(entry.before);
    savedData.current[entry.blockId] = entry.before;
    await saveBlockData(entry.blockId, entry.before);
  }

  async function redo() {
    const entry = future.current.pop();
    if (!entry) return;
    history.current.push(entry);
    setSelectedBlockId(entry.blockId);
    setBlockDraft(entry.after);
    savedData.current[entry.blockId] = entry.after;
    await saveBlockData(entry.blockId, entry.after);
  }

  async function blockAction(action: "up" | "down" | "duplicate" | "hide" | "delete", targetId?: string) {
    const target = targetId ? bundle?.blocks.find((block) => block.id === targetId) ?? null : selectedBlock;
    if (!target || !bundle) return;
    if (targetId && targetId !== selectedBlockId) setSelectedBlockId(targetId);
    const index = bundle.blocks.findIndex((block) => block.id === target.id);
    try {
      if (action === "up" || action === "down") {
        const swapWith = action === "up" ? index - 1 : index + 1;
        if (swapWith < 0 || swapWith >= bundle.blocks.length) return;
        const order = bundle.blocks.map((block) => block.id);
        [order[index], order[swapWith]] = [order[swapWith], order[index]];
        const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}/blocks`, {
          method: "PATCH",
          body: JSON.stringify({ order }),
        });
        applyBundle(next);
      } else if (action === "duplicate") {
        const created = await apiFetch<{ block: AnyBlock; bundle: ProjectBundle }>(
          `/api/projects/${projectId}/blocks`,
          { method: "POST", body: JSON.stringify({ type: target.type, afterBlockId: target.id }) },
        );
        await apiFetch(`/api/projects/${projectId}/blocks/${created.block.id}`, {
          method: "PATCH",
          body: JSON.stringify({ data: target.data, style: target.style }),
        });
        const refreshed = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`);
        applyBundle(refreshed);
        setSelectedBlockId(created.block.id);
      } else if (action === "hide") {
        const next = await apiFetch<{ bundle: ProjectBundle }>(
          `/api/projects/${projectId}/blocks/${target.id}`,
          { method: "PATCH", body: JSON.stringify({ visible: !target.visible }) },
        );
        applyBundle(next.bundle);
      } else {
        const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}/blocks/${target.id}`, {
          method: "DELETE",
        });
        applyBundle(next);
        if (target.id === selectedBlockId) setSelectedBlockId(next.blocks[0]?.id ?? null);
      }
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "블록 작업을 처리하지 못했습니다.", true);
    }
  }

  async function addBlock(type: BlockType, afterBlockId?: string) {
    try {
      const created = await apiFetch<{ block: AnyBlock; bundle: ProjectBundle }>(
        `/api/projects/${projectId}/blocks`,
        { method: "POST", body: JSON.stringify({ type, ...(afterBlockId ? { afterBlockId } : {}) }) },
      );
      applyBundle(created.bundle);
      setSelectedBlockId(created.block.id);
      setTab("blocks");
      setMobileView("panel");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "블록을 추가하지 못했습니다.", true);
    }
  }

  async function saveTitle() {
    if (!bundle || title.trim() === bundle.project.title) return;
    try {
      const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim() || bundle.project.title }),
      });
      applyBundle(next);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "이름을 저장하지 못했습니다.", true);
    }
  }

  async function reviewAction(
    action: "submit" | "approve" | "reject" | "dismiss" | "version",
    extra: Record<string, unknown> = {},
  ) {
    setBusy(action);
    try {
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/review`, {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      });
      applyBundle(response.bundle);
      notify(
        action === "submit"
          ? "검수를 요청했습니다."
          : action === "approve"
            ? "승인했습니다. 이제 판매용 출력을 만들 수 있습니다."
            : action === "reject"
              ? "반려하고 초안으로 되돌렸습니다."
              : action === "dismiss"
                ? "검수 항목을 숨겼습니다."
                : "버전을 만들었습니다.",
      );
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "처리하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function restoreVersion(versionId: string) {
    try {
      const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}/versions/${versionId}/restore`, {
        method: "POST",
      });
      applyBundle(next);
      notify("이전 버전으로 복구했습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "복구하지 못했습니다.", true);
    }
  }

  async function runDraft(options: { maxCostKrw: number; includeFactCandidates: boolean; photoIds: string[] }) {
    setBusy("draft");
    try {
      await apiFetch(`/api/projects/${projectId}/draft`, {
        method: "POST",
        body: JSON.stringify({
          confirmed: true,
          idempotencyKey: newIdempotencyKey("draft"),
          maxCostKrw: options.maxCostKrw,
          scope: { photoIds: options.photoIds, includeFactCandidates: options.includeFactCandidates },
        }),
      });
      const next = await apiFetch<ProjectBundle>(`/api/projects/${projectId}`);
      applyBundle(next);
      setSelectedBlockId(next.blocks[0]?.id ?? null);
      notify("초안을 만들었습니다. 사진에서 확인되지 않은 값은 '확인 필요'로 남겼습니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "초안을 만들지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function runBlockAi(instruction: string) {
    if (!selectedBlock) return;
    setBusy("ai-edit");
    try {
      const response = await apiFetch<{
        proposal: { blockId: string; data: Record<string, unknown>; summary: string };
      }>(`/api/projects/${projectId}/blocks/${selectedBlock.id}/ai-edit`, {
        method: "POST",
        body: JSON.stringify({
          blockId: selectedBlock.id,
          instruction,
          idempotencyKey: newIdempotencyKey("edit"),
          maxCostKrw: 0,
        }),
      });
      setProposal(response.proposal);
      notify("변경안을 만들었습니다. 미리보기를 확인하고 적용하세요.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "AI 수정에 실패했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function applyProposal() {
    if (!proposal || !selectedBlockId) return;
    setBlockDraft(proposal.data);
    const ok = await saveBlockData(selectedBlockId, proposal.data);
    if (ok) {
      setProposal(null);
      notify("변경안을 적용했습니다.");
    }
  }

  async function addFact(input: Record<string, unknown>) {
    setBusy("fact");
    try {
      const response = await apiFetch<{ bundle: ProjectBundle }>(`/api/projects/${projectId}/facts`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      applyBundle(response.bundle);
      notify("사실 항목을 저장했습니다. 승인해야 상세페이지에 사용됩니다.");
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "사실을 저장하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  async function updateFact(factId: string, patch: Record<string, unknown>) {
    setBusy(`fact-${factId}`);
    try {
      const response = await apiFetch<{ bundle: ProjectBundle; recheckedBlocks: string[] }>(
        `/api/projects/${projectId}/facts/${factId}`,
        { method: "PATCH", body: JSON.stringify(patch) },
      );
      applyBundle(response.bundle);
      notify(
        response.recheckedBlocks.length > 0
          ? `승인값을 저장했습니다. 연관 블록 ${response.recheckedBlocks.length}곳에 재검수를 표시했습니다.`
          : "사실 항목을 저장했습니다.",
      );
    } catch (error) {
      notify(error instanceof ApiError ? error.message : "사실을 저장하지 못했습니다.", true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="editor-page" data-testid="editor">
      {loadError && <div className="notice notice-danger">{loadError}</div>}
      {!bundle && !loadError && <p className="muted">불러오는 중…</p>}

      {bundle && (
        <>
          <div className="editor-head">
            <div className="row" style={{ flex: 1, minWidth: 0 }}>
              <input
                className="title-input"
                type="text"
                value={title}
                aria-label="프로젝트 이름"
                onChange={(event) => setTitle(event.target.value)}
                onBlur={() => void saveTitle()}
                data-testid="project-title-input"
              />
              <span className={STATUS_CLASS[bundle.project.status]} data-testid="project-status">
                {PROJECT_STATUS_LABEL[bundle.project.status]}
              </span>
              {actor && (
                <span className="chip chip-draft" data-testid="actor-role">
                  {actor.role === "worker" ? "작업자" : actor.role === "reviewer" ? "검수자" : "관리자"}
                  {actor.owner ? "(소유자)" : ` · ${actor.name}`}
                </span>
              )}
              <span className="small muted" data-testid="save-state">
                {saveState === "saving" ? "저장 중…" : saveState === "saved" ? "자동 저장됨" : ""}
              </span>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn editor-optional"
                onClick={openTextEditor}
                data-testid="edit-text-shortcut"
                title="상품명·제목·문구·스펙·FAQ 를 바로 고칩니다"
              >
                텍스트·내용 수정
              </button>
              <button type="button" className="btn editor-optional" onClick={() => void load()} data-testid="refresh-project">
                새로고침
              </button>
              {bundle.project.status === "draft" && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void reviewAction("submit")}
                  disabled={busy !== null}
                  data-testid="submit-review"
                >
                  검수 요청
                </button>
              )}
              {(bundle.project.status === "needs_review" || bundle.project.status === "draft") && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void reviewAction("approve")}
                  disabled={busy !== null || !bundle.review.canApprove}
                  data-testid="approve-project"
                  title={bundle.review.canApprove ? "승인" : "막는 검수 항목을 먼저 해결하세요"}
                >
                  승인
                </button>
              )}
              {bundle.review.blockingCount > 0 && (
                <button
                  type="button"
                  className="chip chip-block"
                  data-testid="blocking-count"
                  onClick={() => {
                    setTab("review");
                    setMobileView("panel");
                  }}
                  title="눌러서 확인할 정보를 엽니다"
                >
                  막는 항목 {bundle.review.blockingCount}
                </button>
              )}
              {bundle.review.warningCount > 0 && (
                <button
                  type="button"
                  className="chip chip-warn"
                  data-testid="warning-count"
                  onClick={() => {
                    setTab("review");
                    setMobileView("panel");
                  }}
                  title="눌러서 확인할 정보를 엽니다"
                >
                  확인 {bundle.review.warningCount}
                </button>
              )}
            </div>
          </div>

          <div className="editor-quick" data-testid="editor-quick-actions">
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => setTab("chat")}
              data-testid="quick-ai-command"
              title="말로 문구·색상·배치를 한 번에 바꿉니다"
            >
              AI에게 명령하기
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setTab("facts");
                setMobileView("panel");
              }}
              data-testid="quick-facts"
              title="사진 속 글자(OCR) 후보를 승인·사용 안 함으로 정리합니다"
            >
              상품 정보
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={openTextEditor}
              data-testid="quick-manual-edit"
              title="클릭만으로 문구·순서·숨김을 고칩니다"
            >
              직접 편집 (텍스트·배치)
            </button>
            <span className="small muted" data-testid="edit-hint">
              미리보기에서 문구를 클릭하면 오른쪽 편집칸으로 이동하고, 더블클릭하면 그 자리에서 고칩니다.
            </span>
          </div>

          <div className={`editor-grid mv-${mobileView}`}>
            <aside className="panel side-panel">
              <div className="panel-head">
                <span>사진 · 블록</span>
                <span className="small muted">{bundle.photos.length}장</span>
              </div>
              <div className="panel-body">
                <div className="thumb-grid">
                  {bundle.photos.map((photo) => (
                    <div className="thumb" key={photo.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/projects/${projectId}/files/photos/${photo.id}`}
                        alt={photo.originalName}
                        data-testid={`photo-thumb-${photo.id}`}
                      />
                      <div className="thumb-body">
                        <span>
                          {photo.roleSource === "ai"
                            ? AI_CUT_LABEL[photo.aiCutKind ?? ""] ?? "AI 컷"
                            : PHOTO_ROLE_LABEL[photo.role]}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="side-list" data-testid="block-list">
                  {bundle.blocks.map((block, index) => (
                    <div
                      key={block.id}
                      className={`side-item ${block.visible ? "" : "hidden-block"}`}
                      data-testid={`block-row-${block.type}`}
                    >
                      <button
                        type="button"
                        className="side-item-main"
                        aria-current={block.id === selectedBlockId}
                        onClick={() => {
                          setSelectedBlockId(block.id);
                          setTab("blocks");
                          setMobileView("panel");
                        }}
                        data-testid={`block-item-${block.type}`}
                      >
                        <span className="idx">{index + 1}</span>
                        <span style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap", wordBreak: "keep-all" }}>
                          <span>{BLOCK_LABEL[block.type]}</span>
                          {journeyStepFor(block.type) && (
                            <span className="small muted" style={{ flex: "0 0 auto" }}>
                              {journeyStepFor(block.type)!.step}/13
                            </span>
                          )}
                        </span>
                        {block.recheck && <span className="chip chip-warn">재검수</span>}
                        {!block.visible && <span className="small muted">숨김</span>}
                      </button>
                      <span className="side-item-tools">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void blockAction("up", block.id)}
                          disabled={index === 0}
                          aria-label={`${BLOCK_LABEL[block.type]} 위로`}
                          title="위로"
                          data-testid={`block-up-${block.type}`}
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void blockAction("down", block.id)}
                          disabled={index === bundle.blocks.length - 1}
                          aria-label={`${BLOCK_LABEL[block.type]} 아래로`}
                          title="아래로"
                          data-testid={`block-down-${block.type}`}
                        >
                          ▼
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void blockAction("hide", block.id)}
                          aria-label={`${BLOCK_LABEL[block.type]} ${block.visible ? "숨기기" : "보이기"}`}
                          title={block.visible ? "숨기기" : "보이기"}
                          data-testid={`block-eye-${block.type}`}
                        >
                          {block.visible ? "◉" : "○"}
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void blockAction("duplicate", block.id)}
                          aria-label={`${BLOCK_LABEL[block.type]} 복제`}
                          title="복제"
                          data-mobile-hide="true"
                          data-testid={`block-copy-${block.type}`}
                        >
                          ⧉
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          data-mobile-hide="true"
                          onClick={() => void blockAction("delete", block.id)}
                          aria-label={`${BLOCK_LABEL[block.type]} 삭제`}
                          title="삭제"
                          data-testid={`block-del-${block.type}`}
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                  ))}
                </div>

                <label className="field">
                  <span>블록 추가</span>
                  <select
                    defaultValue=""
                    onChange={(event) => {
                      if (event.target.value) void addBlock(event.target.value as BlockType);
                      event.target.value = "";
                    }}
                    data-testid="add-block-select"
                  >
                    <option value="">블록 종류 선택…</option>
                    {BLOCK_TYPES.map((type) => (
                      <option value={type} key={type}>
                        {BLOCK_LABEL[type]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </aside>

            <section className="preview-shell" ref={previewWrap} aria-label="상세페이지 미리보기">
              <div className="preview-bar" data-testid="preview-toolbar">
                <div className="preview-bar-top">
                  <span className="preview-bar-title" data-testid="preview-title" title={bundle.project.title}>
                    {bundle.project.title || "이름 없는 상품"}
                  </span>
                  <div className="preview-bar-actions">
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => openPanelTab("blocks")}
                      data-testid="preview-edit-shortcut"
                      title="미리보기에서 직접 편집 화면으로 이동"
                    >
                      ✏️ 수정
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      onClick={() => openPanelTab("export")}
                      data-testid="preview-export-shortcut"
                      title="판매처 규격으로 내보내기"
                    >
                      📤 내보내기
                    </button>
                  </div>
                </div>
                {!bundle.blocks.some((block) => block.visible) && (
                  <p className="preview-bar-note" data-testid="preview-empty-notice">
                    {bundle.blocks.length > 0
                      ? "모든 블록이 숨김 상태입니다. ✏️ 수정에서 다시 보이게 하세요."
                      : "아직 상세페이지 내용이 없어 사진과 이름만 보여 주고 있어요. ✨ AI 명령 또는 ✏️ 수정으로 이어서 만드세요."}
                  </p>
                )}
              </div>
              <div className="preview-scale" style={{ width: bundle.channel.width * scale, height: previewHeight * scale }}>
                <iframe
                  ref={iframeRef}
                  key={previewKey}
                  className="preview-frame"
                  title="상세페이지 미리보기"
                  data-testid="preview-frame"
                  src={`/api/projects/${projectId}/preview?v=${previewKey}&edit=1`}
                  style={{
                    width: bundle.channel.width,
                    height: previewHeight,
                    transform: `scale(${scale})`,
                    transformOrigin: "top left",
                  }}
                  onLoad={(event) => {
                    const frame = event.currentTarget;
                    setFrameReady((value) => value + 1);
                    // 사진·폰트가 늦게 붙어 높이가 바뀌므로 여러 번 다시 잰다.
                    measurePreview();
                    window.setTimeout(measurePreview, 300);
                    window.setTimeout(measurePreview, 1200);
                    previewObserver.current?.disconnect();
                    const page = frame.contentDocument?.getElementById("ndp-page");
                    if (page && typeof ResizeObserver !== "undefined") {
                      const observer = new ResizeObserver(() => measurePreview());
                      observer.observe(page);
                      previewObserver.current = observer;
                    }
                  }}
                />
              </div>
            </section>

            <aside className="panel tab-panel">
              <div className="tabs" role="tablist" aria-label="편집 패널">
                {PRIMARY_TABS.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    role="tab"
                    aria-selected={tab === item.id}
                    className="tab tab-main"
                    onClick={() => setTab(item.id)}
                    data-testid={`tab-${item.id}`}
                  >
                    {item.label}
                  </button>
                ))}
                <div className="tabs-more">
                  <button
                    type="button"
                    className={`tab tab-more-trigger ${SECONDARY_TABS.some((item) => item.id === tab) ? "is-active" : ""}`}
                    aria-expanded={moreOpen}
                    aria-haspopup="menu"
                    onClick={() => setMoreOpen((value) => !value)}
                    data-testid="tab-more"
                  >
                    {SECONDARY_TABS.some((item) => item.id === tab) ? TAB_LABEL[tab] : "더보기"} ▾
                  </button>
                  {moreOpen && (
                    <div className="tabs-more-panel" role="menu" aria-label="그 밖의 편집 도구">
                      {SECONDARY_TABS.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          role="menuitem"
                          className="tabs-more-item"
                          aria-current={tab === item.id}
                          onClick={() => {
                            setTab(item.id);
                            setMoreOpen(false);
                          }}
                          data-testid={`tab-${item.id}`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="panel-body">
                {tab === "generate" && (
                  <GeneratePanel
                    projectId={projectId}
                    bundle={bundle}
                    busy={busy}
                    setBusy={setBusy}
                    onBundle={applyBundle}
                    notify={notify}
                    autoStart={autoGenerate}
                  />
                )}
                {tab === "photos" && (
                  <PhotosPanel
                    projectId={projectId}
                    bundle={bundle}
                    busy={busy}
                    setBusy={setBusy}
                    onBundle={applyBundle}
                    notify={notify}
                  />
                )}
                {tab === "facts" && (
                  <FactsPanel bundle={bundle} busy={busy} onAdd={addFact} onUpdate={updateFact} />
                )}
                {tab === "blocks" && (
                  <BlocksPanel
                    projectId={projectId}
                    bundle={bundle}
                    block={selectedBlock}
                    draft={blockDraft}
                    onChange={updateBlockData}
                    onStyleChange={updateBlockStyle}
                    onAction={blockAction}
                    onAddBlock={(type) => void addBlock(type, selectedBlockId ?? undefined)}
                    onBundle={applyBundle}
                    onRunDraft={runDraft}
                    onRunAi={runBlockAi}
                    busy={busy}
                    proposal={proposal}
                    onApplyProposal={applyProposal}
                    onCancelProposal={() => setProposal(null)}
                    onUndo={undo}
                    onRedo={redo}
                    canUndo={history.current.length > 0}
                    canRedo={future.current.length > 0}
                    notify={notify}
                  />
                )}
                {tab === "chat" && (
                  <ChatPanel
                    projectId={projectId}
                    bundle={bundle}
                    selectedBlockId={selectedBlockId}
                    onBundle={(next) => {
                      applyBundle(next);
                      // AI 가 고친 블록을 편집 패널에도 즉시 반영해, 다음 입력이 예전 문구로 덮어쓰지 않게 한다.
                      if (selectedBlockId) {
                        const updated = next.blocks.find((item) => item.id === selectedBlockId);
                        if (updated) {
                          const copy = JSON.parse(JSON.stringify(updated.data)) as Record<string, unknown>;
                          setBlockDraft(copy);
                          savedData.current[updated.id] = copy;
                        }
                      }
                    }}
                    notify={notify}
                  />
                )}
                {tab === "review" && (
                  <ReviewPanel
                    projectId={projectId}
                    bundle={bundle}
                    busy={busy}
                    onAction={reviewAction}
                    onRestore={restoreVersion}
                    onRefresh={() => void load()}
                    onJump={(issue: ReviewIssue) => {
                      if (issue.blockId) {
                        setSelectedBlockId(issue.blockId);
                        setTab("blocks");
                      } else if (issue.targetTab) {
                        setTab(issue.targetTab === "edit" ? "blocks" : issue.targetTab);
                      }
                    }}
                  />
                )}
                {tab === "locale" && (
                  <LocalePanel projectId={projectId} bundle={bundle} notify={notify} />
                )}
                {tab === "publish" && (
                  <PublishPanel projectId={projectId} bundle={bundle} notify={notify} onBundle={applyBundle} />
                )}
                {tab === "export" && (
                  <ExportPanel
                    projectId={projectId}
                    bundle={bundle}
                    busy={busy}
                    setBusy={setBusy}
                    onBundle={applyBundle}
                    notify={notify}
                  />
                )}
              </div>
            </aside>
          </div>

          {mobileMoreOpen && (
            <div className="esw-sheet" role="dialog" aria-label="그 밖의 편집 도구">
              <div className="esw-sheet-head">
                <strong>그 밖의 도구</strong>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setMobileMoreOpen(false)}>
                  닫기
                </button>
              </div>
              <div className="esw-sheet-grid">
                {SECONDARY_TABS.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`esw-sheet-item ${tab === item.id && mobileView === "panel" ? "is-active" : ""}`}
                    onClick={() => {
                      setTab(item.id);
                      switchView("panel");
                    }}
                    data-testid={`mobile-more-${item.id}`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`esw-sheet-item ${tab === "photos" && mobileView === "panel" ? "is-active" : ""}`}
                  onClick={() => {
                    setTab("photos");
                    switchView("panel");
                  }}
                  data-testid="mobile-more-photos"
                >
                  사진·색감
                </button>
                <button
                  type="button"
                  className={`esw-sheet-item ${mobileView === "list" ? "is-active" : ""}`}
                  onClick={() => switchView("list")}
                  data-testid="mobile-more-list"
                >
                  블록 순서·숨김
                </button>
              </div>
            </div>
          )}

          <nav className="editor-switch" aria-label="모바일 편집 화면">
            <button
              type="button"
              className={`esw ${mobileView === "preview" ? "is-active" : ""}`}
              aria-current={mobileView === "preview" ? "true" : undefined}
              onClick={() => switchView("preview")}
              data-testid="mobile-tab-preview"
            >
              <span aria-hidden="true">👁️</span>
              미리보기
            </button>
            <button
              type="button"
              className={`esw ${mobileView === "list" ? "is-active" : ""}`}
              aria-current={mobileView === "list" ? "true" : undefined}
              onClick={() => switchView("list")}
              data-testid="mobile-tab-list"
            >
              <span aria-hidden="true">📑</span>
              블록
            </button>
            <button
              type="button"
              className={`esw ${mobileView === "panel" && tab === "chat" ? "is-active" : ""}`}
              aria-current={mobileView === "panel" && tab === "chat" ? "true" : undefined}
              onClick={() => openPanelTab("chat")}
              data-testid="mobile-tab-chat"
            >
              <span aria-hidden="true">✨</span>
              AI 명령
            </button>
            <button
              type="button"
              className={`esw ${mobileView === "panel" && tab === "blocks" ? "is-active" : ""}`}
              aria-current={mobileView === "panel" && tab === "blocks" ? "true" : undefined}
              onClick={() => openPanelTab("blocks")}
              data-testid="mobile-tab-blocks"
            >
              <span aria-hidden="true">✏️</span>
              직접 편집
            </button>
            <button
              type="button"
              className={`esw ${mobileView === "panel" && tab === "export" ? "is-active" : ""}`}
              aria-current={mobileView === "panel" && tab === "export" ? "true" : undefined}
              onClick={() => openPanelTab("export")}
              data-testid="mobile-tab-export"
            >
              <span aria-hidden="true">📤</span>
              내보내기
            </button>
            <button
              type="button"
              className={`esw esw-more ${mobileMoreOpen ? "is-active" : ""}`}
              aria-expanded={mobileMoreOpen}
              onClick={() => setMobileMoreOpen((value) => !value)}
              data-testid="mobile-tab-more"
            >
              <span aria-hidden="true">⋯</span>
              더보기
            </button>
          </nav>
        </>
      )}

      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} role="status" data-testid="toast">
          {toast.message}
        </div>
      )}
    </div>
  );
}
