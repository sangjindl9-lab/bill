/**
 * 생성 건수(크레딧) 서버 검사.
 *
 * 화면을 우회해 API 를 직접 불러도 무료 체험·월 포함 건수를 넘길 수 없게,
 * 프로젝트 생성과 일괄 제작(대량 AI 생성)이 **같은 기준**으로 막힌다.
 */
import type { Repositories } from "@/lib/repositories";
import { paymentRequired } from "@/lib/security/errors";
import { planOverview, type PlanOverview, type PlanOverviewOptions } from "./service";

/** 무료 체험(무료 플랜 + 보너스 크레딧 0) 상태인가 */
export function isFreeTrial(overview: Pick<PlanOverview, "currentPlan" | "usage">): boolean {
  return overview.currentPlan.id === "free" && overview.usage.bonus <= 0;
}

export const BATCH_PAID_ONLY_MESSAGE =
  "일괄 제작(대량 AI 생성)은 유료 요금제에서만 쓸 수 있습니다. 무료 체험은 1건만 만들 수 있어 여러 행을 한 번에 만들 수 없습니다.";
export const BATCH_PAID_ONLY_CODE = "batch_requires_paid_plan";
export const INSUFFICIENT_CREDITS_CODE = "insufficient_credits";
export const TRIAL_ALREADY_USED_CODE = "trial_already_used";

/**
 * 일괄 제작 생성·실행 전 검사.
 * - 무료 체험은 막는다(무료 체험 1건을 일괄로 여러 건 만드는 우회 차단).
 * - 잔여 건수보다 많은 행을 요청하면 402.
 */
export function assertBatchAllowed(
  repos: Repositories,
  ownerKey: string,
  requestedRows: number,
  now = new Date(),
  options: PlanOverviewOptions = {},
): PlanOverview {
  const overview = planOverview(repos, ownerKey, now, options);
  if (isFreeTrial(overview)) {
    throw paymentRequired(BATCH_PAID_ONLY_MESSAGE, BATCH_PAID_ONLY_CODE);
  }
  const count = Math.max(1, Math.trunc(requestedRows));
  if (overview.usage.remaining < count) {
    throw paymentRequired(
      `이번 달 남은 건수는 ${overview.usage.remaining}건입니다. 요청한 ${count}건을 만들 수 없습니다. 요금제를 올리거나 사용권을 충전해 주세요.`,
      INSUFFICIENT_CREDITS_CODE,
    );
  }
  return overview;
}

/**
 * 단건 프로젝트 생성 전 검사(부가 검사).
 * 실제 생성 라우트의 검사와 같은 기준을 쓰도록 한 곳에 둔다.
 */
export function assertCreateAllowed(
  overview: Pick<PlanOverview, "usage">,
  count = 1,
): void {
  if (overview.usage.remaining >= count) return;
  if (overview.usage.limit === 0 && overview.usage.trialConsumed) {
    throw paymentRequired(
      "무료 체험은 같은 기기·IP·계정에서 1회만 제공됩니다. 유료 요금제로 전환하면 바로 만들 수 있습니다.",
      TRIAL_ALREADY_USED_CODE,
    );
  }
  throw paymentRequired(
    `이번 달 포함 건수(${overview.usage.limit}건)를 모두 사용했습니다. 요금제를 올리거나 사용권을 충전하면 계속 만들 수 있습니다.`,
    INSUFFICIENT_CREDITS_CODE,
  );
}
