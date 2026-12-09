import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import { apiUsageView, type ApiUsageFilter } from "@/lib/services/adminOpsService";
import { lastTestResults, maskedKeyStatus, readAiOps, saveAiOps, syncRuntimeOps } from "@/lib/services/opsService";
import type { AiRunRecord } from "@/lib/repositories";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUN_STATUS = ["pending", "succeeded", "failed", "budget_exceeded", "unknown_outcome"] as const;

const schema = z.object({
  enabled: z.boolean().optional(),
  providerOrder: z.enum(["auto", "gemini", "openai"]).optional(),
  fallback: z.boolean().optional(),
  monthlyBudgetKrw: z.number().int().min(0).max(1_000_000_000).optional(),
  perUserDailyLimit: z.number().int().min(0).max(100_000).optional(),
  perUserMonthlyLimit: z.number().int().min(0).max(1_000_000).optional(),
  openaiKey: z.string().max(300).optional(),
  geminiKey: z.string().max(300).optional(),
});

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const store = repos();
    syncRuntimeOps(store);
    const params = request.nextUrl.searchParams;
    const status = params.get("status");
    const filter: ApiUsageFilter = {
      status: (RUN_STATUS as readonly string[]).includes(status ?? "") ? (status as AiRunRecord["status"]) : "all",
      provider: params.get("provider") ?? undefined,
      model: params.get("model") ?? undefined,
      limit: Number(params.get("limit") ?? 100),
    };
    return ok({
      settings: readAiOps(store),
      keys: maskedKeyStatus(store),
      tests: lastTestResults(store),
      usage: apiUsageView(store, filter),
    });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    requireAdmin(request);
    const body = await readJson(request, schema);
    const store = repos();
    const settings = saveAiOps(store, body);
    return ok({
      settings,
      keys: maskedKeyStatus(store),
      message: "AI 운영 설정을 저장했습니다. 새 요청부터 바로 적용됩니다.",
    });
  } catch (error) {
    return fail(error);
  }
}
