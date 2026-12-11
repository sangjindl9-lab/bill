import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { repos } from "@/lib/repos";
import { completeNicepayPayment, type NicepayAuthResponse } from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 나이스페이먼츠 결제창 인증 결과 수신 (returnUrl).
 * - 결제창 JS SDK 가 이 주소로 application/x-www-form-urlencoded POST 를 보낸다.
 * - 금액·주문번호·signature 검증 후 승인 API 를 호출하고, 결과 페이지로 303 리다이렉트한다.
 * - 승인 API 는 이 요청 안에서 끝나므로, 결과 페이지는 DB 상태만 읽는다.
 */
export async function POST(request: NextRequest) {
  const params = await readParams(request);
  let result: Awaited<ReturnType<typeof completeNicepayPayment>>;
  try {
    result = await completeNicepayPayment(repos(), params);
  } catch (error) {
    result = {
      ok: false,
      code: "server_error",
      message: error instanceof Error ? error.message : "결제 결과를 처리하지 못했습니다.",
      orderId: params.orderId ?? null,
      payment: null,
    };
  }

  const target = new URL("/checkout/complete", request.url);
  if (params.orderId) target.searchParams.set("orderId", params.orderId);
  target.searchParams.set("result", result.code);
  return NextResponse.redirect(target, 303);
}

export async function GET() {
  return NextResponse.json(
    { ok: false, message: "결제 결과는 나이스페이먼츠 결제창이 POST 로 전달합니다." },
    { status: 405 },
  );
}

async function readParams(request: NextRequest): Promise<NicepayAuthResponse> {
  const raw = await request.text().catch(() => "");
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(raw) as NicepayAuthResponse;
    } catch {
      return {};
    }
  }
  const form = new URLSearchParams(raw);
  const pick = (key: string): string | undefined => {
    const value = form.get(key);
    return value === null ? undefined : value;
  };
  return {
    authResultCode: pick("authResultCode"),
    authResultMsg: pick("authResultMsg"),
    tid: pick("tid"),
    clientId: pick("clientId"),
    orderId: pick("orderId"),
    amount: pick("amount"),
    authToken: pick("authToken"),
    signature: pick("signature"),
    isBill: pick("isBill"),
  };
}
