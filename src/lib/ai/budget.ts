import { randomUUID } from "node:crypto";
import { config, effectiveMonthlyBudgetKrw } from "@/lib/config";
import type { AiRunRecord, BudgetReservation, Repositories } from "@/lib/repositories";
import { logError } from "@/lib/security/redact";

export interface ReserveInput {
  projectId: string;
  kind: AiRunRecord["kind"];
  provider: string;
  model: string | null;
  idempotencyKey: string;
  estimatedKrw: number;
  scope?: unknown;
}

export type ReserveResult =
  | { ok: true; run: AiRunRecord; deduped: boolean; inProgress: boolean }
  | { ok: false; run: AiRunRecord; reason: "budget"; remainingKrw: number };

const MAX_IDEMPOTENCY_KEY = 120;

/**
 * 유료 호출 예산 관리.
 * - 호출 전에 최대 비용을 예약하고, 월 한도를 넘는 요청은 외부로 보내지 않는다.
 * - 같은 멱등키의 중복 클릭·재전송은 한 번의 실행으로 처리한다.
 * - 타임아웃처럼 결과가 불명확하면 자동 재호출하지 않고 'unknown_outcome'으로 남긴다.
 */
export class BudgetService {
  constructor(
    private readonly repos: Repositories,
    private readonly monthlyBudgetKrw?: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** 관리자 화면에서 저장한 월 예산이 있으면 그 값을 쓴다. */
  private budgetLimit(): number {
    return this.monthlyBudgetKrw ?? effectiveMonthlyBudgetKrw();
  }

  monthPrefix(): string {
    return this.now().toISOString().slice(0, 7);
  }

  spentKrw(): number {
    return this.repos.budget.sumForMonth(this.monthPrefix());
  }

  remainingKrw(): number {
    return Math.max(0, this.budgetLimit() - this.spentKrw());
  }

  reserve(input: ReserveInput): ReserveResult {
    const key = input.idempotencyKey.slice(0, MAX_IDEMPOTENCY_KEY);
    const existing = this.repos.aiRuns.findByKey(key);
    if (existing) {
      return {
        ok: true,
        run: existing,
        deduped: true,
        inProgress: existing.status === "pending",
      };
    }

    const timestamp = this.now().toISOString();
    const runId = randomUUID();

    let created: {
      run: AiRunRecord;
      deduped: boolean;
      blocked?: boolean;
    };
    try {
      created = this.repos.transaction(() => {
      const dup = this.repos.aiRuns.findByKey(key);
      if (dup) return { run: dup, deduped: true as const };

      const spent = this.repos.budget.sumForMonth(timestamp.slice(0, 7));
      const remaining = Math.max(0, this.budgetLimit() - spent);
      if (input.estimatedKrw > remaining) {
        const run: AiRunRecord = {
          id: runId,
          projectId: input.projectId,
          idempotencyKey: key,
          kind: input.kind,
          provider: input.provider,
          model: input.model,
          status: "budget_exceeded",
          scope: input.scope ? JSON.stringify(input.scope) : null,
          estimatedKrw: input.estimatedKrw,
          chargedKrw: 0,
          result: null,
          error: `월 예산을 초과했습니다. (남은 예산 ${remaining.toLocaleString("ko-KR")}원)`,
          needsReview: false,
          durationMs: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        this.repos.aiRuns.insert(run);
        return { run, deduped: false as const, blocked: true as const };
      }

      const run: AiRunRecord = {
        id: runId,
        projectId: input.projectId,
        idempotencyKey: key,
        kind: input.kind,
        provider: input.provider,
        model: input.model,
        status: "pending",
        scope: input.scope ? JSON.stringify(input.scope) : null,
        estimatedKrw: input.estimatedKrw,
        chargedKrw: 0,
        result: null,
        error: null,
        needsReview: false,
        durationMs: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      this.repos.aiRuns.insert(run);

      const reservation: BudgetReservation = {
        id: randomUUID(),
        aiRunId: runId,
        projectId: input.projectId,
        amountKrw: input.estimatedKrw,
        status: "reserved",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      this.repos.budget.insert(reservation);
      return { run, deduped: false as const };
    });
    } catch (error) {
      // 동시에 같은 멱등키가 들어와 UNIQUE 제약에 걸린 경우: 먼저 들어간 작업을 돌려준다.
      const raced = this.repos.aiRuns.findByKey(key);
      if (raced) {
        return { ok: true, run: raced, deduped: true, inProgress: raced.status === "pending" };
      }
      throw error;
    }

    if ("blocked" in created && created.blocked) {
      return {
        ok: false,
        run: created.run,
        reason: "budget",
        remainingKrw: this.remainingKrw(),
      };
    }
    return {
      ok: true,
      run: created.run,
      deduped: created.deduped,
      inProgress: created.run.status === "pending",
    };
  }

  /** 성공: 예약 금액을 실제 사용량으로 확정한다. */
  charge(aiRunId: string, chargedKrw: number, result?: unknown): void {
    this.repos.transaction(() => {
      this.repos.aiRuns.update(aiRunId, {
        status: "succeeded",
        chargedKrw,
        result: result === undefined ? null : JSON.stringify(result),
        needsReview: false,
      });
      const reservation = this.repos.budget.findByRun(aiRunId);
      if (reservation) {
        this.repos.budget.updateStatus(reservation.id, "charged", Math.min(chargedKrw, reservation.amountKrw));
      }
    });
  }

  /** 호출 전 실패: 예약을 돌려준다(중복 차감 없음). */
  refund(aiRunId: string, error: string): void {
    this.repos.transaction(() => {
      this.repos.aiRuns.update(aiRunId, { status: "failed", chargedKrw: 0, error });
      const reservation = this.repos.budget.findByRun(aiRunId);
      if (reservation) this.repos.budget.updateStatus(reservation.id, "refunded", 0);
    });
  }

  /** 결과가 불명확한 타임아웃: 자동 재호출하지 않고 검토 대상으로 남긴다. */
  markUnknown(aiRunId: string, error: string): void {
    logError("ai_timeout_unknown_outcome", error, { aiRunId });
    this.repos.transaction(() => {
      this.repos.aiRuns.update(aiRunId, { status: "unknown_outcome", needsReview: true, error });
      const reservation = this.repos.budget.findByRun(aiRunId);
      if (reservation) this.repos.budget.updateStatus(reservation.id, "unknown");
    });
  }
}
