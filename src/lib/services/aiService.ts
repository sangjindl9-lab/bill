import { randomUUID } from "node:crypto";
import { BudgetService } from "@/lib/ai/budget";
import { keepBannerBlocks } from "@/lib/services/bannerService";
import { getProvider, type AiProvider, type BlockEditProposal, type DraftInput } from "@/lib/ai/provider";
import { config, aiEnabled } from "@/lib/config";
import { generationAvailability } from "@/lib/services/generationService";
import { readAiOps, syncRuntimeOps } from "@/lib/services/opsService";
import { getTemplate } from "@/lib/domain/templates";
import type { AnyBlock, BrandKit, Fact, Photo, Project } from "@/lib/domain/types";
import type { AiRunRecord, Repositories } from "@/lib/repositories";
import { HttpError, conflict, paymentRequired } from "@/lib/security/errors";
import { logInfo } from "@/lib/security/redact";

const TIMEOUT_MS = 60_000;

export interface AiRunOptions {
  idempotencyKey: string;
  maxCostKrw: number;
  scope?: { photoIds: string[]; includeFactCandidates: boolean };
  /** 테스트·교체용 제공자 (기본값: 설정에 따른 제공자) */
  provider?: AiProvider;
  /** 테스트에서 타임아웃을 짧게 만들 때 사용 */
  timeoutMs?: number;
}

export interface DraftRunResult {
  blocks: AnyBlock[];
  run: AiRunRecord;
  deduped: boolean;
}

function buildDraftInput(
  project: Project,
  photos: Photo[],
  facts: Fact[],
  brandKit: BrandKit | null,
  scope: { photoIds: string[]; includeFactCandidates: boolean },
): DraftInput {
  const template = getTemplate(project.templateId);
  return {
    project,
    template,
    photos: scope.photoIds.length
      ? photos.filter((photo) => scope.photoIds.includes(photo.id))
      : photos,
    facts,
    factCandidates: facts.filter((fact) => fact.status !== "approved"),
    brandKit,
    approvedName: facts.find((fact) => fact.kind === "name" && fact.status === "approved")?.value ?? null,
    scope,
  };
}

/**
 * 'AI 초안 만들기' 한 번의 실행.
 * - 멱등키로 중복 클릭·재전송을 한 작업으로 처리한다.
 * - 예산을 먼저 예약하고, 초과 요청은 제공자에게 전달하지 않는다.
 */
export async function runDraft(
  repos: Repositories,
  project: Project,
  photos: Photo[],
  facts: Fact[],
  brandKit: BrandKit | null,
  options: AiRunOptions,
): Promise<DraftRunResult> {
  const provider = options.provider ?? getProvider();
  const scope = options.scope ?? { photoIds: photos.map((photo) => photo.id), includeFactCandidates: false };
  const input = buildDraftInput(project, photos, facts, brandKit, scope);

  const budget = new BudgetService(repos);
  const estimate = provider.estimateDraftCostKrw(input);

  if (options.maxCostKrw < estimate) {
    throw new HttpError(
      422,
      `요청한 비용 상한(${options.maxCostKrw.toLocaleString("ko-KR")}원)이 추정 비용(${estimate.toLocaleString("ko-KR")}원)보다 작습니다.`,
      "cost_cap_too_low",
    );
  }

  const reserved = budget.reserve({
    projectId: project.id,
    kind: "draft",
    provider: provider.id,
    model: provider.model,
    idempotencyKey: options.idempotencyKey,
    estimatedKrw: estimate,
    scope,
  });

  if (!reserved.ok) {
    throw paymentRequired(
      `월 예산을 초과해 실행하지 않았습니다. 남은 예산은 ${reserved.remainingKrw.toLocaleString("ko-KR")}원입니다.`,
    );
  }

  if (reserved.deduped) {
    if (reserved.inProgress) {
      throw conflict("같은 요청이 이미 처리 중입니다. 잠시 후 새로고침해 확인해 주세요.", "in_progress");
    }
    const saved = readRunResult(reserved.run);
    if (saved) {
      return { blocks: saved, run: reserved.run, deduped: true };
    }
    return { blocks: repos.blocks.list(project.id), run: reserved.run, deduped: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS);

  try {
    const blocks = await provider.generateDraft(input, controller.signal);
    const withIds = blocks.map((block) => ({
      ...block,
      id: randomUUID(),
      projectId: project.id,
      updatedAt: new Date().toISOString(),
    }));
    repos.blocks.replaceAll(project.id, keepBannerBlocks(repos, project, withIds));
    budget.charge(reserved.run.id, estimate, { blocks: withIds });
    logInfo("draft_completed", { projectId: project.id, provider: provider.id, blocks: withIds.length });
    return {
      blocks: withIds,
      run: { ...reserved.run, status: "succeeded", chargedKrw: estimate },
      deduped: false,
    };
  } catch (error) {
    clearTimeout(timer);
    if (controller.signal.aborted) {
      budget.markUnknown(reserved.run.id, "응답 시간이 초과되었습니다. 차감 여부 확인 전 자동 재호출하지 않습니다.");
      throw new HttpError(
        504,
        "AI 응답이 시간 내에 오지 않았습니다. 자동으로 다시 호출하지 않았습니다. 사용량 화면에서 차감 여부를 확인해 주세요.",
        "timeout_unknown_outcome",
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    budget.refund(reserved.run.id, message);
    throw new HttpError(502, `초안을 만들지 못했습니다: ${message}`, "provider_failed");
  } finally {
    clearTimeout(timer);
  }
}

function readRunResult(run: AiRunRecord): AnyBlock[] | null {
  if (!run.result) return null;
  try {
    const parsed = JSON.parse(run.result) as { blocks?: AnyBlock[] };
    return Array.isArray(parsed.blocks) ? parsed.blocks : null;
  } catch {
    return null;
  }
}

export interface BlockEditRunResult {
  proposal: BlockEditProposal;
  run: AiRunRecord;
  deduped: boolean;
}

/**
 * 선택한 블록 하나만 AI 로 고친다.
 * 결과는 즉시 적용하지 않고 '적용/취소' 전 미리보기로 돌려준다.
 * 다른 블록과 승인된 사실은 이 함수에서 절대 바뀌지 않는다.
 */
export async function runBlockEdit(
  repos: Repositories,
  project: Project,
  block: AnyBlock,
  facts: Fact[],
  instruction: string,
  options: AiRunOptions,
): Promise<BlockEditRunResult> {
  const provider = options.provider ?? getProvider();
  const input = { block, instruction, approvedFacts: facts.filter((fact) => fact.status === "approved") };
  const estimate = provider.estimateBlockEditCostKrw(input);
  const budget = new BudgetService(repos);

  if (options.maxCostKrw < estimate) {
    throw new HttpError(
      422,
      `요청한 비용 상한이 추정 비용(${estimate.toLocaleString("ko-KR")}원)보다 작습니다.`,
      "cost_cap_too_low",
    );
  }

  const reserved = budget.reserve({
    projectId: project.id,
    kind: "block_edit",
    provider: provider.id,
    model: provider.model,
    idempotencyKey: options.idempotencyKey,
    estimatedKrw: estimate,
    scope: { blockId: block.id, instruction },
  });

  if (!reserved.ok) {
    throw paymentRequired(`월 예산을 초과해 실행하지 않았습니다. 남은 예산은 ${reserved.remainingKrw.toLocaleString("ko-KR")}원입니다.`);
  }
  if (reserved.deduped) {
    if (reserved.inProgress) {
      throw conflict("같은 요청이 이미 처리 중입니다.", "in_progress");
    }
    const stored = reserved.run.result ? (JSON.parse(reserved.run.result) as { proposal?: BlockEditProposal }) : null;
    if (stored?.proposal) {
      return { proposal: stored.proposal, run: reserved.run, deduped: true };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS);
  try {
    const proposal = await provider.proposeBlockEdit(input, controller.signal);
    if (proposal.blockId !== block.id) throw new Error("다른 블록을 수정하는 응답은 적용하지 않습니다.");
    budget.charge(reserved.run.id, estimate, { proposal });
    return { proposal, run: reserved.run, deduped: false };
  } catch (error) {
    clearTimeout(timer);
    if (controller.signal.aborted) {
      budget.markUnknown(reserved.run.id, "블록 수정 응답 시간 초과");
      throw new HttpError(504, "AI 응답 시간이 초과되었습니다. 자동 재호출하지 않았습니다.", "timeout_unknown_outcome");
    }
    const message = error instanceof Error ? error.message : String(error);
    budget.refund(reserved.run.id, message);
    throw new HttpError(502, `블록을 수정하지 못했습니다: ${message}`, "provider_failed");
  } finally {
    clearTimeout(timer);
  }
}

export function aiSettings(repos: Repositories, options: { admin?: boolean } = {}) {
  const admin = options.admin === true;
  syncRuntimeOps(repos);
  const provider = getProvider();
  const budget = new BudgetService(repos);
  const ops = readAiOps(repos);
  return {
    mode: aiEnabled() ? "enabled" : "disabled",
    provider: provider.id,
    model: provider.model,
    externalCalls: provider.external,
    keyConfigured: Boolean(config.anthropicKey) || ops.keySource.openai !== "none" || ops.keySource.gemini !== "none",
    /** 서비스 전체 예산·지출은 관리자에게만 보여 준다. */
    budgetVisible: admin,
    monthlyBudgetKrw: admin ? ops.monthlyBudgetKrw : 0,
    spentKrw: admin ? budget.spentKrw() : 0,
    remainingKrw: admin ? budget.remainingKrw() : 0,
    priceNote: "비용은 토큰 사용량 기준 추정치이며 실제 청구액과 다를 수 있습니다.",
    providers: provider instanceof Object ? [provider.id] : [],
    /** 새 생성 흐름(사진 분석·카피·착용컷) 사용 가능 여부 */
    generation: generationAvailability(repos),
  };
}

export function usageSummary(repos: Repositories, projectId?: string) {
  const month = new Date().toISOString().slice(0, 7);
  const runs = projectId
    ? repos.aiRuns.listByProject(projectId)
    : [];
  const reservations = repos.budget.listForMonth(month);
  return {
    month,
    monthlyBudgetKrw: readAiOps(repos).monthlyBudgetKrw,
    spentKrw: repos.budget.sumForMonth(month),
    reservations,
    runs: runs.map((run) => ({
      id: run.id,
      kind: run.kind,
      provider: run.provider,
      status: run.status,
      estimatedKrw: run.estimatedKrw,
      chargedKrw: run.chargedKrw,
      needsReview: run.needsReview,
      createdAt: run.createdAt,
      error: run.error,
    })),
  };
}
