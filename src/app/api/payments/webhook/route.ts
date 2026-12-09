import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { handleWebhook } from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PG 웹훅. 서명(HMAC-SHA256 hex)을 검증한 뒤에만 결제 상태를 반영한다.
 * 서명 헤더: x-ndp-signature (토스/포트원 모두 공통 형식으로 맞춘다)
 */
export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    const signature = request.headers.get("x-ndp-signature") ?? request.headers.get("x-signature");
    const result = handleWebhook(repos(), raw, signature);
    if (!result.ok) return ok({ ok: false, message: result.message }, { status: result.status ?? 400 });
    return ok({ ok: true, message: result.message });
  } catch (error) {
    return fail(error);
  }
}
