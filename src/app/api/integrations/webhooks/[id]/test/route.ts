import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound, unauthorized } from "@/lib/security/errors";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { deliverWebhook } from "@/lib/webhooks/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const actor = readActor(request);
    requirePermission(actor, "manage_settings");
    const store = repos();
    const webhook = store.webhooks.get(id);
    if (!webhook || webhook.ownerKey !== ownerKey) throw notFound("웹훅을 찾지 못했습니다.");
    const result = await deliverWebhook(store, webhook, "webhook.test", {
      message: "누구나 상세 페이지 웹훅 테스트 전송",
      sentAt: new Date().toISOString(),
    });
    return ok({ delivery: result.delivery });
  } catch (error) {
    return fail(error);
  }
}
