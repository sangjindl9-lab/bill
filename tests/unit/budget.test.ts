import { describe, expect, it, vi } from "vitest";
import type { AiProvider, BlockEditInput, DraftInput } from "@/lib/ai/provider";
import { BudgetService } from "@/lib/ai/budget";
import { HttpError } from "@/lib/security/errors";
import { runDraft } from "@/lib/services/aiService";
import { makeProject } from "./helpers";
import type { AnyBlock } from "@/lib/domain/types";

class FakeProvider implements AiProvider {
  id = "fake-provider";
  model = "fake-model";
  external = true;
  calls = 0;
  constructor(
    private readonly options: {
      estimate?: number;
      delayMs?: number;
      hang?: boolean;
      onCall?: () => void;
    } = {},
  ) {}
  isAvailable(): boolean {
    return true;
  }
  estimateDraftCostKrw(): number {
    return this.options.estimate ?? 0;
  }
  estimateBlockEditCostKrw(): number {
    return this.options.estimate ?? 0;
  }
  async generateDraft(input: DraftInput, signal: AbortSignal): Promise<AnyBlock[]> {
    this.calls += 1;
    this.options.onCall?.();
    if (this.options.hang) {
      return new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    }
    if (this.options.delayMs) await new Promise((resolve) => setTimeout(resolve, this.options.delayMs));
    return [];
  }
  async proposeBlockEdit(input: BlockEditInput): Promise<never> {
    throw new Error("not used");
  }
}

async function setup() {
  const { project, photos, repos } = await makeProject({ photos: 1, title: "예산 테스트" });
  const facts = repos.facts.list(project.id);
  return { project, photos, facts, repos };
}

describe("예산·중복 차감 방지", () => {
  it("월 예산을 넘는 요청은 제공자에게 전송되지 않는다", async () => {
    const { project, photos, facts, repos } = await setup();
    const provider = new FakeProvider({ estimate: 5000 });
    await expect(
      runDraft(repos, project, photos, facts, null, {
        idempotencyKey: "budget-over-1",
        maxCostKrw: 10000,
        provider,
      }),
    ).rejects.toMatchObject({ status: 402 });

    expect(provider.calls).toBe(0);
    const runs = repos.aiRuns.listByProject(project.id);
    expect(runs[0].status).toBe("budget_exceeded");
    expect(runs[0].chargedKrw).toBe(0);
  });

  it("같은 멱등키의 동시 클릭은 한 번만 실행·차감된다", async () => {
    const { project, photos, facts, repos } = await setup();
    const provider = new FakeProvider({ estimate: 0, delayMs: 120 });

    const results = await Promise.allSettled([
      runDraft(repos, project, photos, facts, null, { idempotencyKey: "dup-click-1", maxCostKrw: 0, provider }),
      runDraft(repos, project, photos, facts, null, { idempotencyKey: "dup-click-1", maxCostKrw: 0, provider }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(HttpError);
    expect(provider.calls).toBe(1);

    const runs = repos.aiRuns.listByProject(project.id);
    expect(runs.filter((run) => run.idempotencyKey === "dup-click-1")).toHaveLength(1);
    const reservations = repos.budget.listForMonth(new Date().toISOString().slice(0, 7));
    expect(reservations.filter((item) => item.projectId === project.id)).toHaveLength(1);
  });

  it("타임아웃은 자동 재호출하지 않고 확인 필요로 남긴다", async () => {
    const { project, photos, facts, repos } = await setup();
    const provider = new FakeProvider({ estimate: 0, hang: true });

    await expect(
      runDraft(repos, project, photos, facts, null, {
        idempotencyKey: "timeout-1",
        maxCostKrw: 0,
        provider,
        timeoutMs: 60,
      }),
    ).rejects.toMatchObject({ status: 504 });

    expect(provider.calls).toBe(1);
    const run = repos.aiRuns.findByKey("timeout-1");
    expect(run?.status).toBe("unknown_outcome");
    expect(run?.needsReview).toBe(true);
    expect(run?.chargedKrw).toBe(0);

    // 같은 키로 다시 눌러도 provider 를 다시 부르지 않는다
    const retry = await runDraft(repos, project, photos, facts, null, {
      idempotencyKey: "timeout-1",
      maxCostKrw: 0,
      provider,
    });
    expect(provider.calls).toBe(1);
    expect(retry.deduped).toBe(true);
    expect(retry.run.chargedKrw).toBe(0);
  });

  it("로컬 제공자는 비용 0원으로 실행되고 예약이 차감으로 확정된다", async () => {
    const { project, photos, facts, repos } = await setup();
    const provider = new FakeProvider({ estimate: 0 });
    const result = await runDraft(repos, project, photos, facts, null, {
      idempotencyKey: "local-1",
      maxCostKrw: 0,
      provider,
    });
    expect(result.deduped).toBe(false);
    expect(result.run.chargedKrw).toBe(0);
    const run = repos.aiRuns.findByKey("local-1");
    expect(run?.status).toBe("succeeded");
  });
});

describe("BudgetService 직접 검증", () => {
  it("남은 예산을 계산하고 초과 예약을 막는다", async () => {
    const { repos, project } = await makeProject({ photos: 1, title: "예산 직접 1" });
    const service = new BudgetService(repos, 1000, () => new Date("2030-01-15T00:00:00Z"));
    const first = service.reserve({
      projectId: project.id,
      kind: "draft",
      provider: "fake",
      model: null,
      idempotencyKey: "b-1",
      estimatedKrw: 600,
    });
    expect(first.ok).toBe(true);
    expect(service.remainingKrw()).toBe(400);

    const second = service.reserve({
      projectId: project.id,
      kind: "draft",
      provider: "fake",
      model: null,
      idempotencyKey: "b-2",
      estimatedKrw: 600,
    });
    expect(second.ok).toBe(false);

    const thrice = service.reserve({
      projectId: project.id,
      kind: "draft",
      provider: "fake",
      model: null,
      idempotencyKey: "b-1",
      estimatedKrw: 600,
    });
    expect(thrice.ok && thrice.deduped).toBe(true);
  });

  it("환불된 예약은 사용량에서 빠진다", async () => {
    const { repos, project } = await makeProject({ photos: 1, title: "예산 직접 2" });
    const service = new BudgetService(repos, 1000, () => new Date("2030-02-15T00:00:00Z"));
    const reserved = service.reserve({
      projectId: project.id,
      kind: "draft",
      provider: "fake",
      model: null,
      idempotencyKey: "refund-1",
      estimatedKrw: 700,
    });
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) return;
    service.refund(reserved.run.id, "실패");
    expect(service.spentKrw()).toBe(0);
  });
});
