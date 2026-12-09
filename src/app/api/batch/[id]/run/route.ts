import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { unauthorized } from "@/lib/security/errors";
import { runBatchRows } from "@/lib/batch/service";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { currentUser } from "@/lib/auth/cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const schema = z.object({
  rowIds: z.array(z.string()).max(200).nullable().optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    // 일괄 AI 생성도 회원만 실행한다.
    if (!currentUser(repos(), request)) {
      throw unauthorized(
        "로그인 및 이메일 인증을 마친 회원만 상세페이지를 만들 수 있습니다.",
        "login_required",
      );
    }
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const actor = readActor(request);
    requirePermission(actor, "batch_run");
    const body = await readJson(request, schema);
    const result = await runBatchRows(repos(), ownerKey, id, body.rowIds ?? null);
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
