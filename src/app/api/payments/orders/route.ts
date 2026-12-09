import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireUser } from "@/lib/auth/cookies";
import { createOrder, itemFor, pgStatus } from "@/lib/services/paymentService";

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
    return ok(
      {
        order: {
          orderId: payment.orderId,
          itemName: item.name,
          amountKrw: item.amountKrw,
          status: payment.status,
        },
        pg: pgStatus(store),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
