import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { planOverview } from "@/lib/plans/service";
import { hasUsedTrial, isTrialConsumed, trialSignals } from "@/lib/security/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const store = repos();
    // 화면에도 "이 기기·IP 는 무료 체험을 이미 썼다"를 그대로 보여 준다.
    const trialConsumed = isTrialConsumed(store, ownerKey) || hasUsedTrial(store, trialSignals(request));
    const response = ok(planOverview(store, ownerKey, new Date(), { trialConsumed }));
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
