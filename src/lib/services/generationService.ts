import { randomUUID } from "node:crypto";
import { aiEnabled, config, hasGeminiKey, hasImageProvider, hasOpenaiKey, hasVisionProvider } from "@/lib/config";
import { BudgetService } from "@/lib/ai/budget";
import { assertAiQuota, readAiOps, syncRuntimeOps } from "@/lib/services/opsService";
import { generateCut, attemptSummary, type CutKind } from "@/lib/ai/imageGen";
import { analyzeProductImages, keywordList, type ProductAnalysis } from "@/lib/ai/productAnalysis";
import { generateSalesCopy, type SalesCopy } from "@/lib/ai/salesCopy";
import { buildCategoryPlan, cutLabel } from "@/lib/domain/productCategory";
import type { ProviderAttempt } from "@/lib/ai/providers";
import { createBlock } from "@/lib/domain/blocks";
import { definitionFor } from "@/lib/domain/facts";
import { getTemplate } from "@/lib/domain/templates";
import { type AnyBlock, type Fact, type Photo, type Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { HttpError, paymentRequired } from "@/lib/security/errors";
import { logInfo } from "@/lib/security/redact";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { loadBundle } from "@/lib/services/projectService";
import { keepBannerBlocks } from "@/lib/services/bannerService";

/**
 * '사진 1장 → 완성된 상세페이지' 한 번의 생성 흐름.
 *   1) 사진 분석(Vision)  2) 세일즈 카피·블록  3) 착용컷  4) 상황 연출컷  5) 디테일컷
 * 단계별로 상태를 남기고, 실패한 단계만 다시 실행할 수 있다.
 */

export type StepId = "analyze" | "copy" | "hero" | "usage" | "detail";
export const STEP_ORDER: StepId[] = ["analyze", "copy", "hero", "usage", "detail"];

export interface StepState {
  status: "pending" | "running" | "done" | "failed" | "skipped";
  provider?: string;
  model?: string;
  startedAt?: string;
  finishedAt?: string;
  ms?: number;
  error?: string;
  attempts?: ProviderAttempt[];
  note?: string;
}

export interface GenerationState {
  version: 1;
  startedAt?: string;
  finishedAt?: string;
  steps: Record<StepId, StepState>;
  imageIds: Partial<Record<CutKind, string>>;
  warnings: string[];
}

function emptyState(): GenerationState {
  return {
    version: 1,
    steps: {
      analyze: { status: "pending" },
      copy: { status: "pending" },
      hero: { status: "pending" },
      usage: { status: "pending" },
      detail: { status: "pending" },
    },
    imageIds: {},
    warnings: [],
  };
}

export function readGeneration(project: Project): GenerationState {
  if (!project.aiGeneration) return emptyState();
  try {
    const parsed = JSON.parse(project.aiGeneration) as GenerationState;
    const base = emptyState();
    return {
      ...base,
      ...parsed,
      steps: { ...base.steps, ...(parsed.steps ?? {}) },
      imageIds: parsed.imageIds ?? {},
      warnings: parsed.warnings ?? [],
    };
  } catch {
    return emptyState();
  }
}

export function readAnalysis(project: Project): ProductAnalysis | null {
  if (!project.aiAnalysis) return null;
  try {
    return JSON.parse(project.aiAnalysis) as ProductAnalysis;
  } catch {
    return null;
  }
}

function saveGeneration(repos: Repositories, project: Project, state: GenerationState): void {
  repos.projects.update(project.id, { aiGeneration: JSON.stringify(state) });
}

function startStep(state: GenerationState, step: StepId): GenerationState {
  return {
    ...state,
    steps: {
      ...state.steps,
      [step]: { ...state.steps[step], status: "running", startedAt: new Date().toISOString(), error: undefined },
    },
  };
}

function finishStep(state: GenerationState, step: StepId, patch: Partial<StepState>): GenerationState {
  return {
    ...state,
    steps: { ...state.steps, [step]: { ...state.steps[step], ...patch, finishedAt: new Date().toISOString() } },
  };
}

/** 예산을 예약하고, 한도를 넘으면 외부 호출 전에 멈춘다. */
function reserveBudget(
  repos: Repositories,
  project: Project,
  input: { kind: "analyze" | "copy" | "ai_image"; provider: string; model: string; estimateKrw: number; scope?: unknown; key?: string },
) {
  const budget = new BudgetService(repos);
  const reserved = budget.reserve({
    projectId: project.id,
    kind: input.kind,
    provider: input.provider,
    model: input.model,
    idempotencyKey: (input.key ?? `${input.kind}-${project.id}-${randomUUID()}`).slice(0, 120),
    estimatedKrw: input.estimateKrw,
    scope: input.scope,
  });
  if (!reserved.ok) {
    throw paymentRequired(
      `월 AI 예산을 초과해 실행하지 않았습니다. 남은 예산은 ${reserved.remainingKrw.toLocaleString("ko-KR")}원입니다.`,
    );
  }
  if (reserved.deduped) {
    throw new HttpError(409, "같은 요청이 이미 처리 중입니다. 잠시 후 새로고침해 주세요.", "duplicate_request");
  }
  return { budget, runId: reserved.run.id };
}

async function originalPhotos(repos: Repositories, storage: FileStorage, projectId: string): Promise<{ photo: Photo; buffer: Buffer }[]> {
  const photos = repos.photos.list(projectId).filter((photo) => photo.roleSource !== "ai" && photo.role !== "banner");
  const out: { photo: Photo; buffer: Buffer }[] = [];
  for (const photo of photos) {
    const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
    const key = storageKeys.original(projectId, photo.id, ext);
    if (!storage.exists(key)) continue;
    out.push({ photo, buffer: await storage.get(key) });
  }
  return out;
}

function heroSourcePhoto(photos: Photo[]): Photo | null {
  const originals = photos.filter((photo) => photo.roleSource !== "ai" && photo.role !== "banner");
  return originals.find((photo) => photo.role === "hero") ?? originals[0] ?? null;
}

/* ─────────────────────────── 단계 1: 사진 분석 ─────────────────────────── */

export interface AnalyzeStepResult {
  analysis: ProductAnalysis;
  provider: string;
  attempts: ProviderAttempt[];
  bundle: ReturnType<typeof loadBundle>;
  generation: GenerationState;
}

export async function runAnalyzeStep(
  repos: Repositories,
  project: Project,
  options: { signal?: AbortSignal; storage?: FileStorage; idempotencyKey?: string } = {},
): Promise<AnalyzeStepResult> {
  syncRuntimeOps(repos);
  if (!hasVisionProvider()) {
    throw new HttpError(503, "AI 사진 분석이 꺼져 있습니다. Railway 환경변수(NDP_AI_MODE, GEMINI_API_KEY/OPENAI_API_KEY)를 확인해 주세요.", "ai_disabled");
  }
  const storage = options.storage ?? getStorage();
  const originals = await originalPhotos(repos, storage, project.id);
  if (originals.length === 0) throw new HttpError(422, "상품 사진을 찾지 못했습니다. 사진을 다시 올려 주세요.", "no_photo");
  assertAiQuota(repos, project.ownerKey);

  const state = startStep(readGeneration(project), "analyze");
  saveGeneration(repos, project, state);

  const { budget, runId } = reserveBudget(repos, project, {
    kind: "analyze",
    provider: config.geminiKey ? "gemini" : "openai",
    model: config.geminiTextModel,
    estimateKrw: config.analysisCostKrw,
    scope: { photoIds: originals.map((item) => item.photo.id) },
    key: options.idempotencyKey,
  });

  const startedAt = Date.now();
  try {
    const result = await analyzeProductImages(
      originals.slice(0, 2).map((item) => ({ buffer: item.buffer, mime: item.photo.mime })),
      options.signal,
    );
    budget.charge(runId, config.analysisCostKrw, { provider: result.provider, analysis: result.analysis });
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });
    repos.projects.update(project.id, { aiAnalysis: JSON.stringify(result.analysis) });
    // 판매자가 상품명을 따로 적지 않았으면(파일 이름이 그대로 제목이면) AI가 읽은 이름으로 바꾼다.
    const stem = originals[0].photo.originalName.replace(/\.[^.]+$/, "").trim();
    if (!project.title.trim() || project.title.trim() === stem) {
      repos.projects.update(project.id, { title: result.analysis.productNameKo.slice(0, 120) });
    }
    seedFactsFromAnalysis(repos, project, result.analysis);

    const fresh = repos.projects.get(project.id) ?? project;
    const plan = buildCategoryPlan(result.analysis);
    const next = finishStep(readGeneration(fresh), "analyze", {
      status: "done",
      provider: result.provider,
      model: result.model,
      ms: Date.now() - startedAt,
      attempts: result.attempts,
      note: `${result.analysis.productType} · ${plan.categoryLabel}${plan.includePerson ? " · 모델 컷" : " · 제품 장면 컷"}`,
    });
    saveGeneration(repos, fresh, next);
    logInfo("ai_analyze_done", { projectId: project.id, provider: result.provider });

    return {
      analysis: result.analysis,
      provider: result.provider,
      attempts: result.attempts,
      bundle: loadBundle(repos, repos.projects.get(project.id) ?? fresh),
      generation: next,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    budget.refund(runId, message);
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });
    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), "analyze", { status: "failed", error: message, ms: Date.now() - startedAt });
    saveGeneration(repos, fresh, next);
    throw new HttpError(502, `사진 분석에 실패했습니다. ${message}`, "analyze_failed");
  }
}

/** 분석 결과에서 확인 가능한 값만 사실 카드로 넣는다. (숫자·인증은 만들지 않는다) */
export function seedFactsFromAnalysis(repos: Repositories, project: Project, analysis: ProductAnalysis): void {
  const existing = repos.facts.list(project.id);
  const has = (kind: string) => existing.some((fact) => fact.kind === kind);
  const now = new Date().toISOString();
  const add = (kind: Fact["kind"], label: string, value: string, status: Fact["status"], evidence: string) => {
    if (has(kind) || !value.trim()) return;
    repos.facts.insert({
      id: randomUUID(),
      projectId: project.id,
      kind,
      label,
      value: value.trim().slice(0, 400),
      unit: null,
      source: "ai_suggestion",
      evidence,
      status,
      previousValue: null,
      conflictValue: null,
      updatedAt: now,
      createdAt: now,
    });
  };

  add("sku", "SKU(자동 부여)", `NDP-${project.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`, "approved", "시스템 자동 부여 — 판매 전 실제 상품 코드로 바꿔 주세요.");
  add("name", "상품명", analysis.productNameKo, "approved", "AI 사진 분석 — 사진과 판매자 상품명을 참고해 제안");
  add("category", "카테고리", analysis.category, "approved", "AI 사진 분석");
  add("color", "색상", analysis.colors.join(", "), "approved", "AI 사진 분석(사진에서 보이는 색)");
  add("material", "소재(사진 기준)", analysis.materials.join(", "), "unverified", "사진에서 보이는 질감 기준 — 실제 소재표와 대조해 승인해 주세요.");
  add("size", "사이즈(사진 기준)", analysis.sizeHint, "unverified", "사진 비율 기준 추정 — 실제 치수로 바꿔 주세요.");

  // 사진에 인쇄된 글자(OCR)는 '후보'로만 넣는다. 승인 전에는 페이지에 쓰이지 않는다.
  const known = repos.facts.list(project.id);
  const seen = new Set(known.map((fact) => `${fact.kind}|${fact.value.trim()}`));
  for (const candidate of analysis.textCandidates ?? []) {
    const value = candidate.value.trim().slice(0, 80);
    if (!value) continue;
    const key = `${candidate.kind}|${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    repos.facts.insert({
      id: randomUUID(),
      projectId: project.id,
      kind: candidate.kind,
      label: candidate.label.trim() || definitionFor(candidate.kind)?.label || candidate.kind,
      value,
      unit: null,
      source: "ocr",
      evidence: "사진 속 글자(OCR)에서 읽은 후보 — 승인하기 전에는 페이지에 쓰이지 않습니다.",
      status: "unverified",
      previousValue: null,
      conflictValue: null,
      updatedAt: now,
      createdAt: now,
    });
  }
}

/* ─────────────────────────── 단계 2: 카피·블록 ─────────────────────────── */

export interface CopyStepResult {
  copy: SalesCopy;
  provider: string;
  warnings: string[];
  bundle: ReturnType<typeof loadBundle>;
  generation: GenerationState;
}

export async function runCopyStep(
  repos: Repositories,
  project: Project,
  options: { signal?: AbortSignal; analysis?: ProductAnalysis; idempotencyKey?: string } = {},
): Promise<CopyStepResult> {
  syncRuntimeOps(repos);
  if (!hasVisionProvider()) {
    throw new HttpError(503, "AI 카피 생성이 꺼져 있습니다. Railway 환경변수를 확인해 주세요.", "ai_disabled");
  }
  let analysis = options.analysis ?? readAnalysis(project);
  if (!analysis) {
    const analyzed = await runAnalyzeStep(repos, project, { signal: options.signal });
    project = repos.projects.get(project.id) ?? project;
    analysis = analyzed.analysis;
  }

  assertAiQuota(repos, project.ownerKey);
  const state = startStep(readGeneration(project), "copy");
  saveGeneration(repos, project, state);

  const { budget, runId } = reserveBudget(repos, project, {
    kind: "copy",
    provider: config.geminiKey ? "gemini" : "openai",
    model: config.geminiTextModel,
    estimateKrw: config.copyCostKrw,
    scope: { templateId: project.templateId },
    key: options.idempotencyKey,
  });

  const startedAt = Date.now();
  try {
    const facts = repos.facts.list(project.id);
    const brandKit = project.brandKitId ? repos.brandKits.get(project.brandKitId) : null;
    const copy = await generateSalesCopy(
      { analysis, facts, template: getTemplate(project.templateId), brandKit, productTitle: project.title },
      options.signal,
    );
    budget.charge(runId, config.copyCostKrw, { provider: copy.provider });
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });

    const photos = repos.photos.list(project.id);
    const blocks = buildBlocksFromCopy(project, copy, analysis, photos, facts).map((block) => ({
      ...block,
      id: randomUUID(),
      projectId: project.id,
      updatedAt: new Date().toISOString(),
    }));
    // 이미 붙어 있던 고정 배너(상단·하단)는 AI 초안을 새로 만들어도 유지한다.
    repos.blocks.replaceAll(project.id, keepBannerBlocks(repos, project, blocks));

    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), "copy", {
      status: "done",
      provider: copy.provider,
      model: copy.model,
      ms: Date.now() - startedAt,
      attempts: copy.attempts,
      note: `특장점 ${copy.points.length}개 · FAQ ${copy.faq.length}개`,
    });
    next.warnings = [...new Set([...next.warnings, ...copy.warnings])];
    saveGeneration(repos, fresh, next);

    return {
      copy,
      provider: copy.provider,
      warnings: copy.warnings,
      bundle: loadBundle(repos, repos.projects.get(project.id) ?? fresh),
      generation: next,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    budget.refund(runId, message);
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });
    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), "copy", { status: "failed", error: message, ms: Date.now() - startedAt });
    saveGeneration(repos, fresh, next);
    throw new HttpError(502, `카피를 만들지 못했습니다. ${message}`, "copy_failed");
  }
}

function formatPrice(value: string): string {
  const digits = value.replace(/[^0-9]/g, "");
  if (!digits) return value;
  return `${Number(digits).toLocaleString("ko-KR")}원`;
}

export function buildBlocksFromCopy(
  project: Project,
  copy: SalesCopy,
  analysis: ProductAnalysis,
  photos: Photo[],
  facts: Fact[],
): AnyBlock[] {
  const template = getTemplate(project.templateId);
  const plan = buildCategoryPlan(analysis);
  const originals = photos.filter((photo) => photo.roleSource !== "ai" && photo.role !== "banner");
  const cuts = photos.filter((photo) => photo.roleSource === "ai");
  const byKind = (kind: CutKind) => cuts.find((photo) => photo.aiCutKind === kind) ?? null;
  const heroPhoto = byKind("hero") ?? heroSourcePhoto(photos);
  const usageCut = byKind("usage");
  const detailCut = byKind("detail");
  const approved = facts.filter((fact) => fact.status === "approved");

  const blocks: AnyBlock[] = [];
  let order = 0;

  const push = (type: (typeof template.blockOrder)[number], fill: (block: AnyBlock) => void) => {
    const block = createBlock(type, template, order++);
    fill(block);
    blocks.push(block);
  };

  for (const type of template.blockOrder) {
    switch (type) {
      case "hero":
        push("hero", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "hero" }>["data"];
          data.heading = copy.hero.headline || analysis.productNameKo;
          data.subheading = copy.hero.subheading ?? "";
          data.badge = copy.hero.badge ?? "";
          data.imagePhotoId = heroPhoto?.id ?? null;
          block.factRefs = approved.filter((fact) => fact.kind === "name" || fact.kind === "brand").map((fact) => fact.id);
        });
        break;
      case "hook":
        push("hook", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "hook" }>["data"];
          data.eyebrow = copy.hook.eyebrow || "WHY THIS";
          data.title = copy.hook.title;
          data.body = copy.hook.body;
          data.bullets = copy.hook.bullets;
          data.detailTitle = copy.hook.detailTitle || "상세 설명";
          data.detailBody = copy.hook.detailBody || "";
        });
        break;
      case "points":
        push("points", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "points" }>["data"];
          data.title = plan.pointsTitle || template.labels.points;
          const cutPhotos = [detailCut, usageCut, heroPhoto].filter(Boolean) as Photo[];
          data.items = copy.points.slice(0, 4).map((point, index) => ({
            title: point.title,
            body: point.body,
            tag: point.tag,
            photoId: cutPhotos[index % Math.max(1, cutPhotos.length)]?.id ?? null,
          }));
        });
        break;
      case "gallery":
        push("gallery", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "gallery" }>["data"];
          data.title = plan.galleryTitle || template.labels.gallery;
          data.kicker = plan.galleryKicker;
          const aiItems = cuts.map((photo) => ({
            photoId: photo.id,
            caption: `AI ${cutLabel((photo.aiCutKind ?? "hero") as CutKind, plan)}`,
          }));
          const originalItems = originals.map((photo) => ({ photoId: photo.id, caption: `${analysis.productType} 원본 사진` }));
          data.items = [...aiItems, ...originalItems].slice(0, 8);
        });
        break;
      case "usage":
        push("usage", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "usage" }>["data"];
          data.title = copy.usage.title || plan.usageTitle;
          data.steps = copy.usage.steps.length > 0 ? copy.usage.steps : copy.hook.bullets;
          data.note = copy.styling.body ? `${copy.styling.title ? `${copy.styling.title} · ` : ""}${copy.styling.body}` : "";
        });
        break;
      case "spec": {
        push("spec", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "spec" }>["data"];
          data.title = template.labels.spec;
          const rows = copy.spec.map((row) => ({ label: row.label, value: row.value }));
          const factRows = approved
            .filter((fact) => ["spec", "model", "color", "size", "material", "origin", "certification", "price"].includes(fact.kind))
            .map((fact) => ({
              label: fact.kind === "price" ? "판매가" : fact.label,
              value: fact.kind === "price" ? formatPrice(fact.value) : fact.unit ? `${fact.value} ${fact.unit}` : fact.value,
            }));
          const seen = new Set(rows.map((row) => row.label));
          const analysisRows: { label: string; value: string }[] = [];
          if (analysis.colors.length > 0 && !seen.has("색상")) analysisRows.push({ label: "색상", value: analysis.colors.join(", ") });
          if (analysis.materials.length > 0 && !seen.has("소재")) analysisRows.push({ label: "소재(사진 기준)", value: analysis.materials.join(", ") });
          if (analysis.sizeHint && !seen.has("사이즈")) analysisRows.push({ label: "사이즈(사진 기준)", value: analysis.sizeHint });
          if (analysis.details.length > 0) analysisRows.push({ label: "디테일", value: analysis.details.slice(0, 4).join(" · ") });
          data.rows = [...rows, ...factRows.filter((row) => !seen.has(row.label)), ...analysisRows].slice(0, 20);
          data.showOptions = true;
          block.factRefs = approved.filter((fact) => ["spec", "model", "color", "size", "material", "origin", "certification", "price"].includes(fact.kind)).map((fact) => fact.id);
        });
        break;
      }
      case "components":
        push("components", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "components" }>["data"];
          data.title = template.labels.components;
          data.items = copy.components;
          const merged = [...copy.cautions, ...analysis.cautions];
          const seen = new Set<string>();
          data.cautions = merged
            .filter((item) => {
              const key = item.replace(/[\s\p{P}]/gu, "").slice(0, 8);
              if (!key || seen.has(key)) return false;
              seen.add(key);
              return true;
            })
            .slice(0, 6);
        });
        break;
      case "faq":
        push("faq", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "faq" }>["data"];
          data.title = "자주 묻는 질문";
          data.items = copy.faq;
          data.shipping = copy.shipping || "배송 일정은 결제 화면에서 확인하실 수 있습니다. 도서·산간 지역은 하루이틀 더 걸릴 수 있습니다.";
          data.exchange = copy.exchange || "수령 후 상품에 문제가 있으면 고객센터로 문의해 주세요. 단순 변심 반품은 상품 상태를 확인한 뒤 처리됩니다.";
        });
        break;
      default:
        break;
    }
  }

  return blocks;
}

/* ─────────────────────────── 단계 3~5: 착용·연출·디테일 컷 ─────────────────────────── */

export interface CutStepResult {
  kind: CutKind;
  photoId: string;
  provider: string;
  attempts: ProviderAttempt[];
  bundle: ReturnType<typeof loadBundle>;
  generation: GenerationState;
}

export async function runCutStep(
  repos: Repositories,
  project: Project,
  kind: CutKind,
  options: { signal?: AbortSignal; storage?: FileStorage; idempotencyKey?: string; analysis?: ProductAnalysis } = {},
): Promise<CutStepResult> {
  syncRuntimeOps(repos);
  if (!hasImageProvider()) {
    throw new HttpError(503, "AI 착용컷 생성이 꺼져 있습니다. Railway 환경변수(NDP_IMAGE_PROVIDER, GEMINI_API_KEY/OPENAI_API_KEY)를 확인해 주세요.", "image_disabled");
  }
  const storage = options.storage ?? getStorage();
  let analysis = options.analysis ?? readAnalysis(project);
  if (!analysis) {
    const analyzed = await runAnalyzeStep(repos, project, { signal: options.signal, storage });
    project = repos.projects.get(project.id) ?? project;
    analysis = analyzed.analysis;
  }

  const photos = repos.photos.list(project.id);
  const source = heroSourcePhoto(photos);
  if (!source) throw new HttpError(422, "원본 상품 사진이 없습니다. 사진을 다시 올려 주세요.", "no_photo");
  const ext = source.mime === "image/png" ? "png" : source.mime === "image/webp" ? "webp" : "jpg";
  const buffer = await storage.get(storageKeys.original(project.id, source.id, ext));

  assertAiQuota(repos, project.ownerKey);
  const state = startStep(readGeneration(project), kind);
  saveGeneration(repos, project, state);

  const { budget, runId } = reserveBudget(repos, project, {
    kind: "ai_image",
    provider: config.geminiKey ? "gemini" : "openai",
    model: config.geminiImageModel,
    estimateKrw: config.imageCostKrw,
    scope: { photoId: source.id, cut: kind },
    key: options.idempotencyKey,
  });

  const startedAt = Date.now();
  try {
    const plan = buildCategoryPlan(analysis);
    const cut = await generateCut({
      kind,
      analysis,
      plan,
      product: { buffer, mime: source.mime, filename: source.originalName || `product.${ext}` },
      signal: options.signal,
    });
    budget.charge(runId, config.imageCostKrw, { provider: cut.provider, bytes: cut.buffer.byteLength });
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });

    const photoId = randomUUID();
    await storage.put(storageKeys.original(project.id, photoId, "jpg"), cut.buffer);
    const now = new Date().toISOString();
    const maxOrder = photos.reduce((max, photo) => Math.max(max, photo.orderIndex), 0);
    repos.photos.insert({
      id: photoId,
      projectId: project.id,
      originalName: `${cut.label}.jpg`,
      mime: "image/jpeg",
      width: cut.width,
      height: cut.height,
      bytes: cut.buffer.byteLength,
      role: kind === "detail" ? "detail" : kind === "usage" ? "usage" : "hero",
      roleSource: "ai",
      warnings: [],
      orderIndex: maxOrder + 1,
      createdAt: now,
      provider: cut.provider,
      sourcePhotoId: source.id,
      aiCutKind: kind,
    });

    attachCutToBlocks(repos, project, kind, photoId, analysis);
    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), kind, {
      status: "done",
      provider: cut.provider,
      model: cut.model,
      ms: Date.now() - startedAt,
      attempts: cut.attempts,
      note: attemptSummary(cut.attempts)[0],
    });
    next.imageIds = { ...next.imageIds, [kind]: photoId };
    saveGeneration(repos, fresh, next);
    logInfo("ai_cut_done", { projectId: project.id, kind, provider: cut.provider });

    return {
      kind,
      photoId,
      provider: cut.provider,
      attempts: cut.attempts,
      bundle: loadBundle(repos, repos.projects.get(project.id) ?? fresh),
      generation: next,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    budget.refund(runId, message);
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });
    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), kind, { status: "failed", error: message, ms: Date.now() - startedAt });
    saveGeneration(repos, fresh, next);
    throw new HttpError(502, `컷을 만들지 못했습니다. ${message}`, "cut_failed");
  }
}

/** 만든 컷을 대표 이미지·특장점·갤러리에 자동으로 붙인다. */
function attachCutToBlocks(repos: Repositories, project: Project, kind: CutKind, photoId: string, analysis: ProductAnalysis): void {
  const blocks = repos.blocks.list(project.id);
  const plan = buildCategoryPlan(analysis);
  const photos = repos.photos.list(project.id);
  const cuts = photos.filter((photo) => photo.roleSource === "ai");
  const cutOf = (target: CutKind) => cuts.find((photo) => photo.aiCutKind === target) ?? null;
  const originals = photos.filter((photo) => photo.roleSource !== "ai" && photo.role !== "banner");

  const updated = blocks.map((block) => {
    if (block.type === "hero" && kind === "hero") {
      const data = { ...block.data, imagePhotoId: photoId };
      return { ...block, data } as AnyBlock;
    }
    if (block.type === "gallery") {
      const data = block.data as Extract<AnyBlock, { type: "gallery" }>["data"];
      const aiItems = (["hero", "usage", "detail"] as CutKind[])
        .map((cutKind) => cutOf(cutKind))
        .filter((photo): photo is Photo => Boolean(photo))
        .map((photo) => ({
          photoId: photo.id,
          caption: `AI ${cutLabel((photo.aiCutKind ?? "hero") as CutKind, plan)}`,
        }));
      const originalItems = originals.map((photo) => ({ photoId: photo.id, caption: "상품 원본 사진" }));
      return { ...block, data: { ...data, items: [...aiItems, ...originalItems].slice(0, 8) } } as AnyBlock;
    }
    if (block.type === "points") {
      const data = block.data as Extract<AnyBlock, { type: "points" }>["data"];
      const items = data.items.map((item) => ({ ...item }));
      const slot = kind === "detail" ? 0 : kind === "usage" ? 1 : 2;
      if (items[slot]) items[slot].photoId = photoId;
      return { ...block, data: { ...data, items } } as AnyBlock;
    }
    return block;
  });
  for (const block of updated) {
    repos.blocks.update(project.id, block.id, { data: block.data });
  }
}

/* ─────────────────────────── 전체 실행 ─────────────────────────── */

export interface RunAllResult {
  generation: GenerationState;
  bundle: ReturnType<typeof loadBundle>;
  done: StepId[];
  failed: { step: StepId; error: string }[];
}

export async function runFullGeneration(
  repos: Repositories,
  projectId: string,
  options: { signal?: AbortSignal; steps?: StepId[] } = {},
): Promise<RunAllResult> {
  let project = repos.projects.get(projectId);
  if (!project) throw new HttpError(404, "프로젝트를 찾을 수 없습니다.");
  const steps = options.steps ?? STEP_ORDER;
  const done: StepId[] = [];
  const failed: { step: StepId; error: string }[] = [];

  for (const step of steps) {
    try {
      if (step === "analyze") await runAnalyzeStep(repos, project, { signal: options.signal });
      else if (step === "copy") await runCopyStep(repos, project, { signal: options.signal });
      else await runCutStep(repos, project, step, { signal: options.signal });
      done.push(step);
    } catch (error) {
      failed.push({ step, error: error instanceof Error ? error.message : String(error) });
      // 분석이 실패하면 뒤 단계는 의미가 없다.
      if (step === "analyze") break;
    }
    project = repos.projects.get(projectId) ?? project;
  }

  const fresh = repos.projects.get(projectId) ?? project;
  const state = readGeneration(fresh);
  const finished: GenerationState = {
    ...state,
    finishedAt: new Date().toISOString(),
    warnings: [
      ...new Set([
        ...state.warnings,
        ...(failed.length > 0 ? [`일부 단계 실패: ${failed.map((item) => item.step).join(", ")}`] : []),
      ]),
    ],
  };
  saveGeneration(repos, fresh, finished);

  return { generation: finished, bundle: loadBundle(repos, fresh), done, failed };
}

export function generationAvailability(repos?: Repositories) {
  if (repos) syncRuntimeOps(repos);
  const ops = repos ? readAiOps(repos) : null;
  return {
    vision: hasVisionProvider(),
    image: hasImageProvider(),
    enabled: aiEnabled(),
    mock: config.aiMock,
    perUserDailyLimit: ops?.perUserDailyLimit ?? 0,
    perUserMonthlyLimit: ops?.perUserMonthlyLimit ?? 0,
    providerOrder: ["gemini", "openai"].filter((provider) =>
      provider === "gemini" ? hasGeminiKey() : hasOpenaiKey(),
    ),
    textModels: { gemini: config.geminiTextModel, openai: config.openaiTextModel },
    imageModels: { gemini: config.geminiImageModel, openai: config.openaiImageModel },
    monthlyBudgetKrw: ops?.monthlyBudgetKrw ?? config.monthlyBudgetKrw,
  };
}

export function analysisKeywords(analysis: ProductAnalysis): string[] {
  return keywordList(analysis);
}
