import { createHmac, randomBytes, randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import type { Webhook, WebhookDelivery, WebhookEvent } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";
import { badRequest } from "@/lib/security/errors";

const RATE_LIMIT_PER_MINUTE = 10;
const TIMEOUT_MS = 5_000;

/** 테스트에서만 127.0.0.1 로컬 수신 서버를 허용한다. 운영 기본값은 금지. */
function allowLoopbackForTests(): boolean {
  return process.env.NDP_WEBHOOK_ALLOW_LOOPBACK === "1";
}

export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const value = address.toLowerCase();
    if (value === "::1" || value === "::") return true;
    if (value.startsWith("fc") || value.startsWith("fd")) return true;
    if (value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) return true;
    if (value.startsWith("::ffff:")) return isPrivateAddress(value.replace("::ffff:", ""));
    return false;
  }
  return true;
}

/**
 * SSRF 방어: http/https 만 허용하고, localhost·내부 IP·메타데이터 주소로는 보내지 않는다.
 * 도메인은 실제 DNS 조회 결과까지 검사한다.
 */
export async function assertSafeWebhookUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest("웹훅 주소 형식이 올바르지 않습니다.", "invalid_webhook_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw badRequest("웹훅은 http 또는 https 주소만 등록할 수 있습니다.", "invalid_webhook_url");
  }
  const hostname = url.hostname.toLowerCase();
  if (!allowLoopbackForTests()) {
    if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
      throw badRequest("내부 주소(localhost·내부 도메인)로는 웹훅을 보낼 수 없습니다.", "ssrf_blocked");
    }
    if (hostname === "metadata.google.internal" || hostname === "metadata") {
      throw badRequest("클라우드 메타데이터 주소로는 웹훅을 보낼 수 없습니다.", "ssrf_blocked");
    }
    if (net.isIP(hostname)) {
      if (isPrivateAddress(hostname)) throw badRequest("내부 IP 주소로는 웹훅을 보낼 수 없습니다.", "ssrf_blocked");
    } else {
      let addresses: { address: string }[] = [];
      try {
        addresses = await dns.lookup(hostname, { all: true });
      } catch {
        throw badRequest("웹훅 주소의 도메인을 확인할 수 없습니다.", "dns_failed");
      }
      if (addresses.length === 0) throw badRequest("웹훅 주소의 도메인을 확인할 수 없습니다.", "dns_failed");
      if (addresses.some((entry) => isPrivateAddress(entry.address))) {
        throw badRequest("내부 IP 로 해석되는 주소로는 웹훅을 보낼 수 없습니다.", "ssrf_blocked");
      }
    }
  }
  return url;
}

export function signPayload(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

export function createWebhook(repos: Repositories, ownerKey: string, input: { url: string; events: WebhookEvent[] }) {
  const timestamp = new Date().toISOString();
  const webhook: Webhook = {
    id: randomUUID(),
    ownerKey,
    url: input.url,
    events: input.events,
    secret: `whsec_${randomBytes(24).toString("hex")}`,
    active: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  repos.webhooks.insert(webhook);
  return webhook;
}

export interface WebhookDeliveryResult {
  delivery: WebhookDelivery;
  webhook: Webhook;
}

/** 한 번의 웹훅 전송. 서명·레이트리밋·응답 코드·이력을 모두 남긴다. */
export async function deliverWebhook(
  repos: Repositories,
  webhook: Webhook,
  event: string,
  data: Record<string, unknown>,
): Promise<WebhookDeliveryResult> {
  const timestamp = new Date().toISOString();
  const body = JSON.stringify({ event, timestamp, data });
  const signature = signPayload(webhook.secret, timestamp, body);

  const since = new Date(Date.now() - 60_000).toISOString();
  const recent = repos.webhooks.countDeliveriesSince(webhook.id, since);
  const base = {
    id: randomUUID(),
    webhookId: webhook.id,
    event,
    payload: body,
    signature,
    createdAt: timestamp,
  };

  if (recent >= RATE_LIMIT_PER_MINUTE) {
    const delivery: WebhookDelivery = {
      ...base,
      status: "rate_limited",
      statusCode: null,
      error: `분당 ${RATE_LIMIT_PER_MINUTE}회를 넘어 전송하지 않았습니다.`,
    };
    repos.webhooks.insertDelivery(delivery);
    return { delivery, webhook };
  }

  try {
    const url = await assertSafeWebhookUrl(webhook.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let statusCode: number | null = null;
    let error: string | null = null;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-ndp-event": event,
          "x-ndp-signature": signature,
          "x-ndp-timestamp": timestamp,
        },
        body,
        redirect: "manual",
        signal: controller.signal,
      });
      statusCode = response.status;
      if (response.status >= 300 && response.status < 400) {
        error = "리다이렉트 응답은 따라가지 않습니다(SSRF 방지).";
      }
    } catch (fetchError) {
      error = fetchError instanceof Error ? fetchError.message : "전송하지 못했습니다.";
    } finally {
      clearTimeout(timer);
    }

    const succeeded = statusCode !== null && statusCode >= 200 && statusCode < 300 && !error;
    const delivery: WebhookDelivery = {
      ...base,
      status: succeeded ? "succeeded" : "failed",
      statusCode,
      error,
    };
    repos.webhooks.insertDelivery(delivery);
    return { delivery, webhook };
  } catch (validationError) {
    const delivery: WebhookDelivery = {
      ...base,
      status: "blocked",
      statusCode: null,
      error: validationError instanceof Error ? validationError.message : "차단된 주소입니다.",
    };
    repos.webhooks.insertDelivery(delivery);
    return { delivery, webhook };
  }
}

/** 이벤트 구독 웹훅으로 전송. 실패해도 업무 흐름은 막지 않는다. */
export async function dispatchWebhookEvent(
  repos: Repositories,
  ownerKey: string,
  event: WebhookEvent | "webhook.test",
  data: Record<string, unknown>,
): Promise<WebhookDelivery[]> {
  const webhooks = repos.webhooks
    .list(ownerKey)
    .filter((webhook) => webhook.active && (webhook.events.includes(event as WebhookEvent) || event === "webhook.test"));
  const deliveries: WebhookDelivery[] = [];
  for (const webhook of webhooks) {
    const result = await deliverWebhook(repos, webhook, event, data);
    deliveries.push(result.delivery);
  }
  return deliveries;
}

export function maskSecret(secret: string): string {
  return `${secret.slice(0, 8)}…${secret.slice(-4)}`;
}
