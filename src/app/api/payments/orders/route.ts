import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireUser } from "@/lib/auth/cookies";
import {
  NICEPAY_JS_SDK_URL,
  createOrder,
  itemFor,
  pgClientConfig,
  pgStatus,
} from "@/lib/services/paymentService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  itemKind: z.enum(["plan", "credit"]),
  itemId: z.string().min(1).max(40),
});

export async function POST(request: NextRequest) {
  try {
    const store = repos();
    const user = requireUser(store, request);
    const body = await readJson(request, schema);
    const item = itemFor(store, body.itemKind, body.itemId);
    const payment = createOrder(store, {
      ownerKey: user.ownerKey,
      userId: user.id,
      itemKind: body.itemKind,
      itemId: body.itemId,
    });
    // 결제창을 열지 판단하는 값은 이 응답 하나로 끝낸다.
    // (PgStatus 에는 ready 가 없어서, 예전에는 화면이 created.pg.ready 를 undefined 로 받아
    //  키가 저장돼 있어도 "PG 연동 준비 중" 폴백으로 빠졌다.)
    const clientPg = pgClientConfig(store);
    return ok(
      {
        order: {
          orderId: payment.orderId,
          itemName: item.name,
          amountKrw: item.amountKrw,
          status: payment.status,
        },
        pg: {
          provider: clientPg.provider,
          mode: clientPg.mode,
          ready: clientPg.ready,
          // 준비 전에는 키를 내보내지 않는다(서버는 결제창에 필요한 공개 키만 내려 준다).
          clientKey: clientPg.ready ? clientPg.clientKey : "",
          blockedReason: clientPg.blockedReason,
          scriptUrl: NICEPAY_JS_SDK_URL,
          statusText: pgStatus(store).statusText,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
