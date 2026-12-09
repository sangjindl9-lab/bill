import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { readAnalysis, readGeneration, runAnalyzeStep, runCopyStep, runCutStep, generationAvailability, STEP_ORDER } from "@/lib/services/generationService";
import { repos } from "@/lib/repos";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { currentUser } from "@/lib/auth/cookies";
import { unauthorized } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const requestSchema = z.object({
  step: z.enum(["analyze", "copy", "hero", "usage", "detail", "extra"]),
  idempotencyKey: z.string().min(6).max(120).optional(),
});

/** 생성 진행 상태·사진 분석 결과를 돌려준다. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const analysis = readAnalysis(project);
    return ok({
      generation: readGeneration(project),
      analysis,
      availability: generationAvailability(store),
      steps: STEP_ORDER,
    });
  } catch (error) {
    return fail(error);
  }
}

/**
 * 한 단계씩 실행한다. (사진 분석 → 카피 → 착용컷 → 연출컷 → 디테일컷)
 * 이미지 한 장은 보통 20~60초가 걸리므로 단계별로 나눠 진행 상태를 보여 준다.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    // AI 생성도 회원만 실행한다(비로그인·미인증 호출 차단).
    if (!currentUser(store, request)) {
      throw unauthorized(
        "로그인 및 이메일 인증을 마친 회원만 상세페이지를 만들 수 있습니다.",
        "login_required",
      );
    }
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, requestSchema);
    const key = body.idempotencyKey ? `${body.step}-${project.id}-${body.idempotencyKey}` : undefined;

    if (body.step === "analyze") {
      const result = await runAnalyzeStep(store, project, { idempotencyKey: key });
      return ok({ analysis: result.analysis, provider: result.provider, generation: result.generation, bundle: result.bundle });
    }
    if (body.step === "copy") {
      const result = await runCopyStep(store, project, { idempotencyKey: key });
      return ok({ copy: result.copy, provider: result.provider, warnings: result.warnings, generation: result.generation, bundle: result.bundle });
    }
    const result = await runCutStep(store, project, body.step, { idempotencyKey: key });
    return ok({ kind: result.kind, photoId: result.photoId, provider: result.provider, generation: result.generation, bundle: result.bundle });
  } catch (error) {
    return fail(error);
  }
}

/** 헬스체크용: 현재 프로젝트 사진 수·분석 유무만 확인한다. */
export async function HEAD(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const bundle = loadBundle(store, project);
    return new Response(null, { status: 204, headers: { "x-photos": String(bundle.photos.length) } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
