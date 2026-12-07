import http from "node:http";
import type { AddressInfo } from "node:net";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWebhook } from "@/lib/webhooks/service";
import {
  assertSafeWebhookUrl,
  deliverWebhook,
  isPrivateAddress,
  signPayload,
} from "@/lib/webhooks/service";
import { testContext } from "./helpers";

interface Received {
  body: string;
  signature: string | null;
  timestamp: string | null;
}

let server: http.Server;
let port = 0;
let received: Received[] = [];

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        body: Buffer.concat(chunks).toString("utf8"),
        signature: request.headers["x-ndp-signature"] as string | null,
        timestamp: request.headers["x-ndp-timestamp"] as string | null,
      });
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env.NDP_WEBHOOK_ALLOW_LOOPBACK;
});

describe("3차 — 웹훅 SSRF·서명·레이트리밋", () => {
  it("내부 IP·localhost·메타데이터 주소를 차단한다", async () => {
    delete process.env.NDP_WEBHOOK_ALLOW_LOOPBACK;
    for (const url of [
      "http://127.0.0.1/hook",
      "http://localhost/hook",
      "http://10.0.0.5/hook",
      "http://192.168.0.10/hook",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/hook",
      "file:///etc/passwd",
      "ftp://example.com/hook",
    ]) {
      await expect(assertSafeWebhookUrl(url)).rejects.toBeInstanceOf(Error);
    }
    expect(isPrivateAddress("127.0.0.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    expect(isPrivateAddress("::ffff:127.0.0.1")).toBe(true);
  });

  it("HMAC-SHA256 서명으로 전송하고 이력을 남긴다", async () => {
    process.env.NDP_WEBHOOK_ALLOW_LOOPBACK = "1";
    const { repos } = testContext();
    const ownerKey = `webhook-${Date.now()}`;
    const webhook = createWebhook(repos, ownerKey, {
      url: `http://127.0.0.1:${port}/hook`,
      events: ["review.approved"],
    });
    received = [];
    const result = await deliverWebhook(repos, webhook, "review.approved", { projectId: "p1" });
    expect(result.delivery.status).toBe("succeeded");
    expect(result.delivery.statusCode).toBe(200);
    expect(received).toHaveLength(1);
    const expected = signPayload(webhook.secret, received[0].timestamp ?? "", received[0].body);
    expect(received[0].signature).toBe(expected);
    expect(received[0].signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    const payload = JSON.parse(received[0].body) as { event: string; data: { projectId: string } };
    expect(payload.event).toBe("review.approved");
    expect(payload.data.projectId).toBe("p1");
    expect(repos.webhooks.listDeliveries(webhook.id)[0].status).toBe("succeeded");
  });

  it("서명 검증 실패를 재현할 수 없다(다른 secret 이면 다른 서명)", () => {
    const a = signPayload("secret-a", "2026-01-01T00:00:00.000Z", "{}");
    const b = signPayload("secret-b", "2026-01-01T00:00:00.000Z", "{}");
    expect(a).not.toBe(b);
    expect(crypto.createHmac("sha256", "secret-a").update("2026-01-01T00:00:00.000Z.{}").digest("hex")).toBe(
      a.replace("sha256=", ""),
    );
  });

  it("내부 주소로 전송하면 blocked 로 기록한다", async () => {
    delete process.env.NDP_WEBHOOK_ALLOW_LOOPBACK;
    const { repos } = testContext();
    const ownerKey = `webhook-blocked-${Date.now()}`;
    const webhook = createWebhook(repos, ownerKey, {
      url: `http://127.0.0.1:${port}/hook`,
      events: ["review.approved"],
    });
    const result = await deliverWebhook(repos, webhook, "review.approved", {});
    expect(result.delivery.status).toBe("blocked");
    expect(result.delivery.error).toContain("내부");
  });

  it("분당 10회를 넘으면 전송하지 않는다", async () => {
    process.env.NDP_WEBHOOK_ALLOW_LOOPBACK = "1";
    const { repos } = testContext();
    const ownerKey = `webhook-rate-${Date.now()}`;
    const webhook = createWebhook(repos, ownerKey, {
      url: `http://127.0.0.1:${port}/hook`,
      events: ["review.approved"],
    });
    let last = await deliverWebhook(repos, webhook, "review.approved", { n: 0 });
    for (let index = 1; index < 10; index++) {
      last = await deliverWebhook(repos, webhook, "review.approved", { n: index });
    }
    expect(last.delivery.status).toBe("succeeded");
    const limited = await deliverWebhook(repos, webhook, "review.approved", { n: 10 });
    expect(limited.delivery.status).toBe("rate_limited");
    expect(limited.delivery.error).toContain("분당");
  });
});
