import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, readJson, withOwnerCookie, ownerForWrite } from "@/lib/api";
import { WEBHOOK_EVENTS, webhookCreateSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { assertSafeWebhookUrl, createWebhook, maskSecret } from "@/lib/webhooks/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerForWrite(repos(), request);
    const store = repos();
    const response = ok({
      events: WEBHOOK_EVENTS,
      webhooks: store.webhooks.list(ownerKey).map((webhook) => ({
        ...webhook,
        secretMasked: maskSecret(webhook.secret),
        deliveries: store.webhooks.listDeliveries(webhook.id, 10),
      })),
      note: "서명은 x-ndp-signature: sha256=HMAC_SHA256(secret, timestamp + '.' + body) 입니다. 내부 IP·localhost 로는 전송하지 않습니다.",
    });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerForWrite(repos(), request);
    const actor = readActor(request);
    requirePermission(actor, "manage_settings");
    const body = await readJson(request, webhookCreateSchema);
    await assertSafeWebhookUrl(body.url);
    const webhook = createWebhook(repos(), ownerKey, body);
    const response = ok(
      {
        webhook: { ...webhook, secretMasked: maskSecret(webhook.secret) },
        note: "Secret 은 등록 응답에서 한 번만 전체가 표시됩니다. 이후에는 마스킹됩니다.",
      },
      { status: 201 },
    );
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
