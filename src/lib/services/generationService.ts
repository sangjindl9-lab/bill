import { randomUUID } from "node:crypto";
import { aiEnabled, config, hasGeminiKey, hasImageProvider, hasOpenaiKey, hasVisionProvider } from "@/lib/config";
import { BudgetService } from "@/lib/ai/budget";
import { assertAiQuota, readAiOps, syncRuntimeOps } from "@/lib/services/opsService";
import { generateCut, attemptSummary, cropForDetail, type CutKind } from "@/lib/ai/imageGen";
import { analyzeProductImages, keywordList, type ProductAnalysis } from "@/lib/ai/productAnalysis";
import { generateSalesCopy, type SalesCopy } from "@/lib/ai/salesCopy";
import { buildCategoryPlan, cutLabel } from "@/lib/domain/productCategory";
import { buildPhotoLayout } from "@/lib/domain/photoLayout";
import { DETAIL_BLOCK_ORDER } from "@/lib/domain/persuasion";
import { resolvePersuasion } from "@/lib/ai/persuasionCopy";
import type { ProviderAttempt } from "@/lib/ai/providers";
import { createBlock } from "@/lib/domain/blocks";
import { definitionFor } from "@/lib/domain/facts";
import { getTemplate } from "@/lib/domain/templates";
import { type AnyBlock, type BlockType, type Fact, type Photo, type Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { HttpError, paymentRequired } from "@/lib/security/errors";
import { logInfo } from "@/lib/security/redact";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { loadBundle } from "@/lib/services/projectService";
import { keepBannerBlocks } from "@/lib/services/bannerService";
import { planOverview, spendExtraCredit } from "@/lib/plans/service";

/**
 * '사진 1장 → 완성된 상세페이지' 한 번의 생성 흐름.
 *   1) 사진 분석(Vision)  2) 세일즈 카피·블록  3) 착용컷  4) 상황 연출컷  5) 디테일컷
 * 단계별로 상태를 남기고, 실패한 단계만 다시 실행할 수 있다.
 */

export type StepId = "analyze" | "copy" | "hero" | "usage" | "detail" | "extra";
export const STEP_ORDER: StepId[] = ["analyze", "copy", "hero", "usage", "detail", "extra"];
export const CUT_STEPS: CutKind[] = ["hero", "usage", "detail", "extra"];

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
      extra: { status: "pending" },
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

/**
 * 컷마다 다른 원본 사진을 참조하게 한다.
 *  - hero → 1번, usage → 2번, detail → 3번, extra → 마지막
 *  - 이미 다른 컷이 쓴 원본은 피하고, 원본이 1장뿐이면 그 1장을 쓴다(구도는 프롬프트로 바꾼다).
 */
export function sourcePhotoForCut(photos: Photo[], kind: CutKind): Photo | null {
  const originals = photos
    .filter((photo) => photo.roleSource !== "ai" && photo.role !== "banner")
    .sort((a, b) => a.orderIndex - b.orderIndex);
  if (originals.length === 0) return null;
  const used = new Set(
    photos.filter((photo) => photo.roleSource === "ai" && photo.aiCutKind).map((photo) => photo.sourcePhotoId ?? ""),
  );
  const preferredIndex =
    kind === "hero" ? 0 : kind === "usage" ? 1 : kind === "detail" ? 2 : Math.max(0, originals.length - 1);
  const preferred = originals[Math.min(preferredIndex, originals.length - 1)];
  if (!used.has(preferred.id)) return preferred;
  return originals.find((photo) => !used.has(photo.id)) ?? preferred;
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
  assertNotSample(project);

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
  assertNotSample(project);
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
  const approved = facts.filter((fact) => fact.status === "approved");
  // 13섹션 설득 구조의 카피 — AI 가 비워 둔 섹션은 분석 결과로 채운다.
  const persuasion = resolvePersuasion(copy, analysis);
  const layout = buildPhotoLayout(photos, Math.min(4, Math.max(1, copy.points.length)));
  // 5번째(솔루션) 섹션은 사진이 있어야 설득이 된다. 사진이 모자라면 혜택 행에서
  // 한 장을 옮겨 솔루션을 비우지 않는다(같은 사진을 두 번 쓰지는 않는다).
  const galleryPhotoIds = [...layout.galleryPhotoIds];
  const pointPhotoIds = [...layout.pointPhotoIds];
  if (galleryPhotoIds.length === 0) {
    const moveIndex = pointPhotoIds.findIndex((id) => Boolean(id));
    const moved = moveIndex >= 0 ? pointPhotoIds[moveIndex] : null;
    if (moved) {
      pointPhotoIds[moveIndex] = null;
      galleryPhotoIds.push(moved);
    }
  }
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  const captionOf = (photoId: string): string => {
    const photo = photoById.get(photoId);
    if (!photo) return "상품 사진";
    if (photo.roleSource === "ai" && photo.aiCutKind) return `AI ${cutLabel(photo.aiCutKind as CutKind, plan)}`;
    return `${analysis.productType} 원본 사진`;
  };

  const blocks: AnyBlock[] = [];
  let order = 0;

  const push = (type: BlockType, fill: (block: AnyBlock) => void) => {
    const block = createBlock(type, template, order++);
    fill(block);
    blocks.push(block);
  };

  // 13섹션 감정 여정 순서로 블록을 세운다 (히어로 → 공감 → 문제 → 전후 → 솔루션 →
  // 사용법 → 확인 → 신뢰 → 혜택 → 상품 정보 → 안심 → 비교 → 필터 → 구성품 → FAQ → 마지막 안내).
  for (const type of DETAIL_BLOCK_ORDER) {
    switch (type) {
      case "hero":
        push("hero", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "hero" }>["data"];
          data.heading = copy.hero.headline || analysis.productNameKo;
          data.subheading = copy.hero.subheading ?? "";
          data.badge = copy.hero.badge ?? "";
          data.imagePhotoId = layout.heroPhotoId;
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
          data.items = copy.points.slice(0, 4).map((point, index) => ({
            title: point.title,
            body: point.body,
            tag: point.tag,
            photoId: pointPhotoIds[index] ?? null,
          }));
        });
        break;
      case "gallery":
        push("gallery", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "gallery" }>["data"];
          // 5번째 섹션(솔루션 소개) — 카테고리 배지는 그대로 두고 제목만 솔루션 카피를 쓴다.
          data.title = persuasion.solution.title || plan.galleryTitle || template.labels.gallery;
          data.kicker = plan.galleryKicker;
          data.items = galleryPhotoIds.map((photoId) => ({ photoId, caption: captionOf(photoId) }));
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
      case "problem":
        push("problem", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "problem" }>["data"];
          data.title = persuasion.problem.title;
          data.body = persuasion.problem.body;
          data.causes = persuasion.problem.causes;
        });
        break;
      case "story":
        push("story", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "story" }>["data"];
          data.title = persuasion.story.title;
          data.beforeLabel = persuasion.story.beforeLabel;
          data.beforeBody = persuasion.story.beforeBody;
          data.afterLabel = persuasion.story.afterLabel;
          data.afterBody = persuasion.story.afterBody;
          data.turn = persuasion.story.turn;
          // 전후 섹션은 글자로만 만든다 — 사진은 히어로·솔루션·혜택에 나눠 쓴다(같은 사진 재사용 금지).
          data.photoId = null;
        });
        break;
      case "proof":
        push("proof", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "proof" }>["data"];
          data.title = persuasion.proof.title;
          data.body = persuasion.proof.body;
          data.highlights = persuasion.proof.highlights;
          // 실제 후기는 AI 가 쓰지 않는다 — 빈 칸을 남겨 판매자가 직접 넣는다.
          data.quotes = [];
        });
        break;
      case "authority":
        push("authority", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "authority" }>["data"];
          data.title = persuasion.authority.title;
          data.body = persuasion.authority.body;
          data.name = persuasion.authority.name;
          data.role = persuasion.authority.role;
          data.points = persuasion.authority.points;
          block.factRefs = approved.filter((fact) => fact.kind === "brand" || fact.kind === "origin").map((fact) => fact.id);
        });
        break;
      case "risk":
        push("risk", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "risk" }>["data"];
          data.title = persuasion.risk.title;
          data.body = persuasion.risk.body;
          data.items = persuasion.risk.items;
          data.note = persuasion.risk.note;
        });
        break;
      case "compare":
        push("compare", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "compare" }>["data"];
          data.title = persuasion.compare.title;
          data.beforeLabel = persuasion.compare.beforeLabel;
          data.afterLabel = persuasion.compare.afterLabel;
          data.rows = persuasion.compare.rows;
        });
        break;
      case "filter":
        push("filter", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "filter" }>["data"];
          data.title = persuasion.filter.title;
          data.recommendTitle = persuasion.filter.recommendTitle;
          data.recommend = persuasion.filter.recommend;
          data.cautionTitle = persuasion.filter.cautionTitle;
          data.caution = persuasion.filter.caution;
        });
        break;
      case "cta":
        push("cta", (block) => {
          const data = block.data as Extract<AnyBlock, { type: "cta" }>["data"];
          data.title = persuasion.cta.title;
          data.body = persuasion.cta.body;
          data.buttonLabel = persuasion.cta.buttonLabel;
          data.note = persuasion.cta.note;
        });
        break;
      default:
        break;
    }
  }

  return blocks;
}

/* ─────────────────────── 단계 3~6: 사용·연출·디테일·추가 컷 ─────────────────────── */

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
  const source = sourcePhotoForCut(photos, kind);
  if (!source) throw new HttpError(422, "원본 상품 사진이 없습니다. 사진을 다시 올려 주세요.", "no_photo");
  const ext = source.mime === "image/png" ? "png" : source.mime === "image/webp" ? "webp" : "jpg";
  const sourceBuffer = await storage.get(storageKeys.original(project.id, source.id, ext));
  // 디테일컷은 원본을 확대 크롭해서 넣는다 — 전체 구도를 그대로 되돌려 주는 것을 막는다.
  const product =
    kind === "detail"
      ? { ...(await cropForDetail(sourceBuffer)), filename: `detail-${source.originalName || "product"}.jpg` }
      : { buffer: sourceBuffer, mime: source.mime, filename: source.originalName || `product.${ext}` };

  // 이미 있는 사진(원본·앞서 만든 컷)과 지문이 비슷하면 같은 사진으로 본다.
  const avoidHashes = photos.map((photo) => photo.phash).filter((hash): hash is string => Boolean(hash));
  const avoidScenes = photos
    .filter((photo) => photo.roleSource === "ai" && photo.aiCutKind)
    .map((photo) => `${photo.originalName}`);

  assertAiQuota(repos, project.ownerKey);
  assertNotSample(project);
  // 이미 있는 컷을 다시 만드는 것은 기본 4컷에 포함되지 않는다 → 1장당 1크레딧.
  // 크레딧이 없으면 이미지 생성만 막고, 편집·명령·내보내기는 그대로 쓸 수 있다.
  const regenerating = photos.some(
    (photo) => photo.roleSource === "ai" && photo.aiCutKind === kind && photo.warnings.every((warning) => warning.code !== "duplicate_cut"),
  );
  let chargedExtra = false;
  if (regenerating) {
    // 요금제 화면과 같은 기준으로 남은 건수를 본다: 삭제해도 줄지 않는 누적 사용량 + 이번 주기 재생성분.
    // (예전에는 지금 남아 있는 프로젝트만 세어, 프로젝트를 지우면 재생성 크레딧이 되살아났다)
    if (planOverview(repos, project.ownerKey).usage.remaining <= 0) {
      throw new HttpError(
        402,
        "이미지를 새로 만들 크레딧이 없습니다. AI 명령·직접 편집·템플릿 변경·내보내기는 크레딧 없이 계속 쓸 수 있습니다. 충전하면 컷을 다시 만들 수 있습니다.",
        "credit_exhausted",
      );
    }
    chargedExtra = true;
  }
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
      product,
      avoidScenes,
      avoidHashes,
      sourceHash: source.phash ?? undefined,
      maxRetries: 1,
      signal: options.signal,
    });
    budget.charge(runId, config.imageCostKrw, { provider: cut.provider, bytes: cut.buffer.byteLength });
    repos.aiRuns.update(runId, { durationMs: Date.now() - startedAt });
    if (chargedExtra) spendExtraCredit(repos, project.ownerKey, 1);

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
      role: kind === "hero" ? "hero" : kind === "usage" ? "usage" : kind === "detail" ? "detail" : "side",
      roleSource: "ai",
      warnings: cut.duplicate
        ? [
            {
              code: "duplicate_cut" as const,
              message:
                cut.notes[cut.notes.length - 1] ??
                "원본 사진이나 다른 컷과 거의 같아 페이지 배치에서 제외했습니다. ‘다시’를 눌러 새로 만들 수 있습니다.",
            },
          ]
        : [],
      orderIndex: maxOrder + 1,
      createdAt: now,
      provider: cut.provider,
      sourcePhotoId: source.id,
      aiCutKind: kind,
      phash: cut.hash,
    });

    applyPhotoLayout(repos, project, analysis);
    const fresh = repos.projects.get(project.id) ?? project;
    const next = finishStep(readGeneration(fresh), kind, {
      status: "done",
      provider: cut.provider,
      model: cut.model,
      ms: Date.now() - startedAt,
      attempts: cut.attempts,
      note: [attemptSummary(cut.attempts)[0], ...cut.notes].filter(Boolean).join(" · "),
    });
    next.imageIds = { ...next.imageIds, [kind]: photoId };
    if (cut.duplicate) {
      next.warnings = [
        ...new Set([
          ...next.warnings,
          `${cut.label}이 원본과 거의 같아 페이지에 넣지 않았습니다. 단계 목록에서 ‘다시’를 눌러 새로 만들 수 있습니다.`,
        ]),
      ];
    }
    saveGeneration(repos, fresh, next);
    logInfo("ai_cut_done", { projectId: project.id, kind, provider: cut.provider, duplicate: cut.duplicate });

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
    next.warnings = [
      ...new Set([...next.warnings, `${cutLabel(kind, buildCategoryPlan(analysis))} 생성 실패: ${message}`]),
    ];
    saveGeneration(repos, fresh, next);
    throw new HttpError(502, `컷을 만들지 못했습니다. ${message}`, "cut_failed");
  }
}

/**
 * 사진을 대표 이미지·특장점·갤러리에 다시 배치한다.
 * 같은 사진이 두 블록에 들어가지 않도록 매번 전체 배치를 새로 계산한다.
 */
export function applyPhotoLayout(repos: Repositories, project: Project, analysis: ProductAnalysis): void {
  const blocks = repos.blocks.list(project.id);
  const plan = buildCategoryPlan(analysis);
  const photos = repos.photos.list(project.id);
  const photoById = new Map(photos.map((photo) => [photo.id, photo]));
  const captionOf = (photoId: string): string => {
    const photo = photoById.get(photoId);
    if (!photo) return "상품 사진";
    if (photo.roleSource === "ai" && photo.aiCutKind) return `AI ${cutLabel(photo.aiCutKind as CutKind, plan)}`;
    return `${analysis.productType} 원본 사진`;
  };
  const pointsBlock = blocks.find((block) => block.type === "points") as Extract<AnyBlock, { type: "points" }> | undefined;
  const pointsCount = Math.min(4, Math.max(1, pointsBlock?.data.items.length ?? 3));
  const layout = buildPhotoLayout(photos, pointsCount);

  const updated = blocks.map((block) => {
    if (block.type === "hero") {
      const data = block.data as Extract<AnyBlock, { type: "hero" }>["data"];
      if (data.imagePhotoId === layout.heroPhotoId) return block;
      return { ...block, data: { ...data, imagePhotoId: layout.heroPhotoId } } as AnyBlock;
    }
    if (block.type === "gallery") {
      const data = block.data as Extract<AnyBlock, { type: "gallery" }>["data"];
      const items = layout.galleryPhotoIds.map((photoId) => ({ photoId, caption: captionOf(photoId) }));
      const same = items.length === data.items.length && items.every((item, index) => data.items[index]?.photoId === item.photoId);
      if (same) return block;
      return { ...block, data: { ...data, items } } as AnyBlock;
    }
    if (block.type === "points") {
      const data = block.data as Extract<AnyBlock, { type: "points" }>["data"];
      const items = data.items.map((item, index) => ({ ...item, photoId: layout.pointPhotoIds[index] ?? null }));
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

/**
 * 샘플 상품은 크레딧 없이 구경하는 용도다. 유료 AI 호출을 돌리면 샘플만 반복해 만들어
 * 무료로 이미지를 계속 생성할 수 있으므로 막는다(편집·AI 명령·내보내기는 그대로 가능).
 */
function assertNotSample(project: Project): void {
  if (project.isSample) {
    throw new HttpError(
      403,
      "샘플 상품에서는 AI 생성을 할 수 없습니다. ‘새 상품 만들기’로 내 사진을 올려 시작해 주세요. 편집·AI 명령·내보내기는 샘플에서도 써 볼 수 있습니다.",
      "sample_no_generation",
    );
  }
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
    // 서비스 전체 예산은 공개 응답에 싣지 않는다(관리자 화면에서만 확인).
    monthlyBudgetKrw: 0,
  };
}

export function analysisKeywords(analysis: ProductAnalysis): string[] {
  return keywordList(analysis);
}
