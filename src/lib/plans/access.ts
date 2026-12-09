import type { Repositories } from "@/lib/repositories";
import { paymentRequired } from "@/lib/security/errors";
import { planOverview, type PlanOverview, type PlanOverviewOptions } from "./service";

/**
 * 내보내기·다운로드 권한.
 *
 * 무료 체험(플랜 free, 유료 크레딧 없음)은 미리보기·편집까지만 쓸 수 있고,
 * 실제 이미지·HTML·ZIP 내보내기와 다운로드는 유료 플랜(또는 관리자·결제로 받은 크레딧)에서만 열린다.
 * 서버가 이 함수 하나로 판정하므로 화면을 우회해도 API 가 402 로 막는다.
 */
export const PAID_EXPORT_MESSAGE =
  "무료 체험에서는 미리보기와 편집까지만 가능합니다. 실제 이미지·HTML 내보내기·다운로드는 유료 요금제 이용 시 열립니다.";

export const PAID_EXPORT_CODE = "paid_export_required";

export function exportAllowedFor(overview: Pick<PlanOverview, "currentPlan" | "usage">): boolean {
  return overview.currentPlan.id !== "free" || overview.usage.bonus > 0;
}

/** 무료 체험이면 402(paid_export_required)로 막는다. */
export function assertExportAllowed(
  repos: Repositories,
  ownerKey: string,
  options: PlanOverviewOptions = {},
): PlanOverview {
  const overview = planOverview(repos, ownerKey, new Date(), options);
  if (!exportAllowedFor(overview)) {
    throw paymentRequired(PAID_EXPORT_MESSAGE, PAID_EXPORT_CODE);
  }
  return overview;
}
