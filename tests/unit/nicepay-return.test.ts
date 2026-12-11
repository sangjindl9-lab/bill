import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/nicepay/return/route";

function returnRequest(baseUrl: string, headers: Record<string, string>): NextRequest {
  const body = new URLSearchParams({
    authResultCode: "0000",
    authResultMsg: "인증 성공",
    tid: "UT0000TESTTID",
    clientId: "S2_test_client",
    orderId: "NDP-TEST-00000001",
    amount: "19900",
    authToken: "NICEUNTTBTEST",
    signature: "deadbeef",
  }).toString();
  return new NextRequest(`${baseUrl}/api/payments/nicepay/return`, {
    method: "POST",
    body,
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
  });
}

describe("나이스페이먼츠 returnUrl 라우트", () => {
  it("리버스 프록시 뒤에서도 외부에서 보인 주소로 303 리다이렉트한다", async () => {
    const response = await POST(
      returnRequest("http://localhost:8080", {
        "x-forwarded-host": "nuguna-detail-page-production.up.railway.app",
        "x-forwarded-proto": "https",
      }),
    );
    expect(response.status).toBe(303);
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith("https://nuguna-detail-page-production.up.railway.app/checkout/complete?")).toBe(true);
    expect(location).toContain("orderId=NDP-TEST-00000001");
    // 키가 없고 주문도 없는 테스트 주문이므로 승인 없이 주문 없음으로 돌려준다.
    expect(location).toContain("result=order_not_found");
  });

  it("프록시 헤더가 없으면 요청 자체의 호스트를 쓴다", async () => {
    const response = await POST(returnRequest("http://127.0.0.1:3100", {}));
    expect(response.status).toBe(303);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain(":3100/checkout/complete?");
    expect(location).toContain("orderId=NDP-TEST-00000001");
  });

  it("GET 으로는 결과를 받지 않는다", async () => {
    const { GET } = await import("@/app/api/payments/nicepay/return/route");
    const response = await GET();
    expect(response.status).toBe(405);
  });
});
