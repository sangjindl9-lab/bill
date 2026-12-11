import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { PAYMENT_POLICY, NICEPAY_JS_SDK_URL, pgClientConfig } from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 결제창을 열기 전에 필요한 공개 설정만 내려 준다 (secret 은 절대 내보내지 않는다). */
export async function GET(request: NextRequest) {
  try {
    void request;
    const config = pgClientConfig(repos());
    return ok({
      provider: config.provider,
      mode: config.mode,
      clientKey: config.ready ? config.clientKey : "",
      ready: config.ready,
      blockedReason: config.blockedReason,
      scriptUrl: NICEPAY_JS_SDK_URL,
      policy: PAYMENT_POLICY,
    });
  } catch (error) {
    return fail(error);
  }
}
