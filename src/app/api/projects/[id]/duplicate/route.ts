import type { NextRequest } from "next/server";
import { fail, ok, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { paymentRequired } from "@/lib/security/errors";
import { currentUser } from "@/lib/auth/cookies";
import { planOverview } from "@/lib/plans/service";
import { getProjectOrThrow, duplicateAsTemplate } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const ownerKey = resolveOwnerKey(store, request);
    const source = getProjectOrThrow(store, id, ownerKey);
    // 복제도 새 상세페이지 1건이다 — 한도를 넘긴 상태에서 복제로 새 크레딧이 생기지 않게 막는다.
    const member = currentUser(store, request);
    const usage = planOverview(store, member?.ownerKey ?? (ownerKey as string)).usage;
    if (usage.remaining <= 0) {
      throw paymentRequired(
        "이번 달 포함 건수를 모두 사용해 복제할 수 없습니다. 요금제를 올리거나 충전하면 계속 만들 수 있습니다.",
        "credit_exhausted",
      );
    }
    const project = duplicateAsTemplate(store, source, ownerKey as string);
    return ok({ project, note: "레이아웃과 스타일만 복제했습니다. 사진·SKU·사양은 비어 있습니다." }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
