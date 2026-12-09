import { randomUUID } from "node:crypto";
import { BudgetService } from "@/lib/ai/budget";
import { config } from "@/lib/config";
import type { Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { LIMITS, isLimited, recordHit } from "@/lib/security/rateLimit";
import { readAiOps } from "@/lib/services/opsService";

/**
 * AI 명령·대화 수정·레퍼런스 색감처럼 "무료 수정"으로 제공하는 외부 텍스트 호출의 안전장치.
 * - 월 운영 예산에서 호출 원가를 예약한다(예산이 없으면 외부로 보내지 않는다).
 * - 소유자별 호출 빈도를 제한한다.
 * 막히면 null 을 돌려주고, 호출한 쪽은 비용이 들지 않는 로컬 규칙으로 처리한다.
 */
export interface TextCallTicket {
  succeed(detail?: unknown): void;
  fail(message: string): void;
}

export function reserveTextCall(repos: Repositories, project: Project, label: string): TextCallTicket | null {
  if (config.aiMock) return { succeed: () => undefined, fail: () => undefined };
  if (!readAiOps(repos).enabled) return null;
  if (isLimited(LIMITS.aiText, project.ownerKey)) return null;

  const estimate = config.copyCostKrw;
  const budget = new BudgetService(repos);
  const reserved = budget.reserve({
    projectId: project.id,
    kind: "block_edit",
    provider: "chain",
    model: null,
    idempotencyKey: `${label}-${project.id}-${randomUUID()}`.slice(0, 120),
    estimatedKrw: estimate,
    scope: { label },
  });
  if (!reserved.ok || reserved.deduped) return null;
  recordHit(LIMITS.aiText, project.ownerKey);
  const runId = reserved.run.id;
  return {
    succeed: (detail) => budget.charge(runId, estimate, detail === undefined ? { label } : detail),
    fail: (message) => budget.refund(runId, message.slice(0, 300)),
  };
}
