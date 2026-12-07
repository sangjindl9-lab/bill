import { randomUUID } from "node:crypto";
import { BudgetService } from "@/lib/ai/budget";
import type { Photo, PhotoDerivative, Project } from "@/lib/domain/types";
import { getBgProvider, type StagedCutRequest } from "@/lib/photos/background";
import type { Repositories } from "@/lib/repositories";
import { HttpError, notFound, paymentRequired, unprocessable } from "@/lib/security/errors";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { loadBundle } from "@/lib/services/projectService";

const TIMEOUT_MS = 60_000;

export interface StagedCutServiceResult {
  derivative: PhotoDerivative;
  notes: string[];
  bundle: ReturnType<typeof loadBundle>;
  estimateKrw: number;
  chargedKrw: number;
  providerId: string;
  externalCalls: boolean;
}

/**
 * 연출 컷 생성 — 원본은 읽기만 하고, 결과는 항상 별도 파생본으로 저장한다.
 * 외부 유료 제공자를 고른 경우에만 예산을 예약하고, 한도를 넘으면 호출하지 않는다.
 */
export async function createStagedCut(
  repos: Repositories,
  project: Project,
  photo: Photo,
  request: StagedCutRequest,
  storage: FileStorage = getStorage(),
): Promise<StagedCutServiceResult> {
  const provider = getBgProvider(request.providerId);
  const estimate = provider.estimateCostKrw(request);
  const maxCost = request.maxCostKrw ?? (provider.external ? 0 : 0);

  if (estimate > maxCost) {
    throw new HttpError(
      422,
      `요청한 비용 상한(${maxCost.toLocaleString("ko-KR")}원)이 예상 비용(${estimate.toLocaleString("ko-KR")}원)보다 작습니다.`,
      "cost_cap_too_low",
    );
  }

  const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
  const originalKey = storageKeys.original(project.id, photo.id, ext);
  if (!storage.exists(originalKey)) throw notFound("원본 사진 파일이 없습니다.");
  const original = await storage.get(originalKey);

  const budget = new BudgetService(repos);
  const idempotencyKey = (request.idempotencyKey ?? `staged-${randomUUID()}`).slice(0, 120);
  let runId: string | null = null;

  if (estimate > 0) {
    const reserved = budget.reserve({
      projectId: project.id,
      kind: "image_bg",
      provider: provider.id,
      model: null,
      idempotencyKey,
      estimatedKrw: estimate,
      scope: { photoId: photo.id, mode: request.mode },
    });
    if (!reserved.ok) {
      throw paymentRequired(
        `월 예산을 초과해 외부 이미지 생성을 실행하지 않았습니다. 남은 예산은 ${reserved.remainingKrw.toLocaleString("ko-KR")}원입니다.`,
      );
    }
    if (reserved.deduped) {
      throw new HttpError(409, "같은 연출 컷 요청이 이미 처리되었습니다. 새 요청으로 다시 시도해 주세요.", "duplicate_request");
    }
    runId = reserved.run.id;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let result;
  try {
    result = await provider.render(original, request, controller.signal);
  } catch (error) {
    if (runId) budget.refund(runId, error instanceof Error ? error.message : "render failed");
    throw new HttpError(
      422,
      error instanceof Error ? error.message : "연출 컷을 만들지 못했습니다.",
      "staged_cut_failed",
    );
  } finally {
    clearTimeout(timer);
  }

  if (result.buffer.byteLength > 15 * 1024 * 1024) {
    if (runId) budget.refund(runId, "output too large");
    throw unprocessable("연출 컷 파일이 너무 큽니다. 여백·크기를 줄여 주세요.");
  }

  const derivativeId = randomUUID();
  await storage.put(storageKeys.derivative(project.id, derivativeId), result.buffer);
  const derivative: PhotoDerivative = {
    id: derivativeId,
    projectId: project.id,
    photoId: photo.id,
    kind: "staged",
    params: result.params,
    width: result.width,
    height: result.height,
    provider: result.provider,
    staged: true,
    label: result.label,
    createdAt: new Date().toISOString(),
  };
  repos.derivatives.insert(derivative);
  if (runId) budget.charge(runId, estimate, { derivativeId });

  return {
    derivative,
    notes: result.notes,
    bundle: loadBundle(repos, repos.projects.get(project.id) ?? project),
    estimateKrw: estimate,
    chargedKrw: runId ? estimate : 0,
    providerId: provider.id,
    externalCalls: provider.external,
  };
}
