import { randomUUID } from "node:crypto";
import { config, effectiveMonthlyBudgetKrw } from "@/lib/config";
import {
  EMPTY_PG_CONFIG,
  PG_MODE_LABEL,
  PG_PROVIDER_LABEL,
  type Payment,
  type PaymentItemKind,
  type PgConfig,
  type PgMode,
  type PgProvider,
} from "@/lib/domain/payments";
import { CREDIT_PACKS } from "@/lib/domain/phase23";
import type { Repositories } from "@/lib/repositories";
import { badRequest, conflict, notFound } from "@/lib/security/errors";
import { hmacHex } from "@/lib/services/authService";
import { effectivePlans } from "@/lib/services/opsService";
import { PLAN_TERM_DAYS, grantPaidPlan } from "@/lib/plans/term";

/**
 * PG 연결 설정과 결제.
 * - 키는 settings(pg:config)에만 저장하고 화면에는 마스킹해서 돌려준다.
 * - 키가 없으면 "미연동(테스트 준비)" 상태로 정직하게 표시하고, 결제 승인을 흉내 내지 않는다.
 * - 결제 완료(confirm 또는 webhook)에서만 플랜·크레딧을 반영한다.
 */

const PG_SETTINGS_KEY = "pg:config";

export function readPgConfig(repos: Repositories): PgConfig {
  const raw = repos.settings.get(PG_SETTINGS_KEY);
  if (!raw) return { ...EMPTY_PG_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<PgConfig>;
    return {
      provider: parsed.provider === "portone" ? "portone" : "toss",
      mode: parsed.mode === "live" ? "live" : "test",
      clientKey: parsed.clientKey ?? "",
      secretKey: parsed.secretKey ?? "",
      webhookSecret: parsed.webhookSecret ?? "",
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return { ...EMPTY_PG_CONFIG };
  }
}

export function isPgConfigured(repos: Repositories): boolean {
  const pg = readPgConfig(repos);
  return Boolean(pg.clientKey && pg.secretKey);
}

function mask(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}${"*".repeat(Math.min(16, value.length - 8))}${value.slice(-4)}`;
}

export interface PgStatus {
  provider: PgProvider;
  providerLabel: string;
  mode: PgMode;
  modeLabel: string;
  configured: boolean;
  /** 사람이 읽는 상태 문구 — 미연동이면 '미연동(테스트 준비)' */
  statusText: string;
  clientKeyMasked: string;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  updatedAt: string | null;
  /** 브라우저 결제창을 띄울 수 있는지 */
  checkoutReady: boolean;
}

export function pgStatus(repos: Repositories): PgStatus {
  const pg = readPgConfig(repos);
  const configured = Boolean(pg.clientKey && pg.secretKey);
  return {
    provider: pg.provider,
    providerLabel: PG_PROVIDER_LABEL[pg.provider],
    mode: pg.mode,
    modeLabel: PG_MODE_LABEL[pg.mode],
    configured,
    statusText: configured
      ? `${PG_PROVIDER_LABEL[pg.provider]} ${PG_MODE_LABEL[pg.mode]} · 키 저장됨`
      : "미연동(테스트 준비) — PG 키를 등록하면 결제창을 열 수 있습니다.",
    clientKeyMasked: mask(pg.clientKey),
    hasSecretKey: Boolean(pg.secretKey),
    hasWebhookSecret: Boolean(pg.webhookSecret),
    updatedAt: pg.updatedAt,
    checkoutReady: configured,
  };
}

export interface PgConfigInput {
  provider?: PgProvider;
  mode?: PgMode;
  clientKey?: string;
  secretKey?: string;
  webhookSecret?: string;
}

export function savePgConfig(repos: Repositories, input: PgConfigInput): PgStatus {
  const current = readPgConfig(repos);
  const provider: PgProvider = input.provider === "portone" ? "portone" : input.provider === "toss" ? "toss" : current.provider;
  const mode: PgMode = input.mode === "live" ? "live" : input.mode === "test" ? "test" : current.mode;
  // 빈 문자열은 "그대로 두기", '-' 는 "지우기" 로 다룬다.
  const nextValue = (value: string | undefined, previous: string) => {
    if (value === undefined) return previous;
    if (value === "-") return "";
    return value.trim() || previous;
  };

  const next: PgConfig = {
    provider,
    mode,
    clientKey: nextValue(input.clientKey, current.clientKey),
    secretKey: nextValue(input.secretKey, current.secretKey),
    webhookSecret: nextValue(input.webhookSecret, current.webhookSecret),
    updatedAt: new Date().toISOString(),
  };
  if (next.clientKey && next.clientKey.length < 6) throw badRequest("Client Key 형식을 확인해 주세요.");
  repos.settings.set(PG_SETTINGS_KEY, JSON.stringify(next));
  return pgStatus(repos);
}

/* ─────────────────────────── 주문 ─────────────────────────── */

export interface OrderInput {
  ownerKey: string;
  userId: string | null;
  itemKind: PaymentItemKind;
  itemId: string;
}

export function itemFor(repos: Repositories, itemKind: PaymentItemKind, itemId: string): { name: string; amountKrw: number } {
  if (itemKind === "plan") {
    const plan = effectivePlans(repos).find((item) => item.id === itemId);
    if (!plan) throw badRequest("없는 요금제입니다.");
    if (plan.priceKrw <= 0) throw badRequest("무료 요금제는 결제가 필요하지 않습니다.");
    return { name: `${plan.name} 요금제 ${PLAN_TERM_DAYS}일 이용권 (${plan.monthlyProjects}건)`, amountKrw: plan.priceKrw };
  }
  const pack = CREDIT_PACKS.find((item) => item.id === itemId);
  if (!pack) throw badRequest("없는 크레딧 상품입니다.");
  return { name: `추가 크레딧 ${pack.name}`, amountKrw: pack.priceKrw };
}

export function createOrder(repos: Repositories, input: OrderInput): Payment {
  const item = itemFor(repos, input.itemKind, input.itemId);
  const pg = readPgConfig(repos);
  const now = new Date().toISOString();
  const orderId = `NDP-${now.slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const payment: Payment = {
    id: randomUUID(),
    orderId,
    ownerKey: input.ownerKey,
    userId: input.userId,
    itemKind: input.itemKind,
    itemId: input.itemId,
    itemName: item.name,
    amountKrw: item.amountKrw,
    provider: pg.provider,
    mode: pg.mode,
    status: "pending",
    paymentKey: null,
    receiptUrl: null,
    failureReason: null,
    createdAt: now,
    paidAt: null,
  };
  repos.payments.create(payment);
  return payment;
}

/** 결제 완료 반영 — 플랜 변경 또는 크레딧 충전. 같은 주문은 한 번만 반영한다. */
export function applyPaidOrder(repos: Repositories, payment: Payment): Payment {
  if (payment.status === "paid") return payment;

  if (payment.itemKind === "plan") {
    // 결제 1회 = 30일 이용권. 기간이 끝나면 무료로 돌아간다(같은 요금제를 다시 결제하면 이어 붙는다).
    grantPaidPlan(repos, payment.ownerKey, payment.itemId);
  } else {
    const pack = CREDIT_PACKS.find((item) => item.id === payment.itemId);
    const current = Number(repos.settings.get(`credit-bonus:${payment.ownerKey}`) ?? 0) || 0;
    repos.settings.set(`credit-bonus:${payment.ownerKey}`, String(current + (pack?.count ?? 0)));
  }

  repos.payments.update(payment.id, { status: "paid", paidAt: new Date().toISOString() });
  return { ...payment, status: "paid", paidAt: new Date().toISOString() };
}

export interface VerifyResult {
  ok: boolean;
  paymentKey?: string;
  receiptUrl?: string;
  reason?: string;
}

/**
 * 제공자 검증. 네트워크가 없거나 키가 없으면 실패로 남기고, 절대 승인으로 꾸미지 않는다.
 * 테스트에서는 verifier 를 주입해 검증 경로만 확인한다.
 */
export async function confirmOrder(
  repos: Repositories,
  orderId: string,
  input: { paymentKey?: string; amountKrw?: number },
  verifier?: (payment: Payment, input: { paymentKey?: string; amountKrw?: number }) => Promise<VerifyResult>,
): Promise<Payment> {
  const payment = repos.payments.getByOrderId(orderId);
  if (!payment) throw notFound("주문을 찾을 수 없습니다.");
  if (payment.status === "paid") return payment;

  const pg = readPgConfig(repos);
  if (!pg.clientKey || !pg.secretKey) {
    throw conflict("PG 연동 준비 중(테스트 모드)입니다. 결제는 아직 처리되지 않았습니다.", "pg_not_configured");
  }
  if (typeof input.amountKrw === "number" && input.amountKrw !== payment.amountKrw) {
    repos.payments.update(payment.id, { status: "failed", failureReason: "결제 금액이 주문 금액과 다릅니다." });
    throw badRequest("결제 금액이 주문 금액과 다릅니다.");
  }

  const result = verifier
    ? await verifier(payment, input)
    : await verifyWithProvider(pg, payment, input);

  if (!result.ok) {
    repos.payments.update(payment.id, { status: "failed", failureReason: result.reason ?? "결제 승인에 실패했습니다." });
    throw conflict(result.reason ?? "결제 승인에 실패했습니다.", "payment_failed");
  }

  repos.payments.update(payment.id, {
    paymentKey: result.paymentKey ?? input.paymentKey ?? null,
    receiptUrl: result.receiptUrl ?? null,
  });
  return applyPaidOrder(repos, { ...payment, paymentKey: result.paymentKey ?? input.paymentKey ?? null });
}

async function verifyWithProvider(
  pg: PgConfig,
  payment: Payment,
  input: { paymentKey?: string; amountKrw?: number },
): Promise<VerifyResult> {
  try {
    if (pg.provider === "toss") {
      if (!input.paymentKey) return { ok: false, reason: "paymentKey 가 없습니다." };
      const response = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${pg.secretKey}:`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          paymentKey: input.paymentKey,
          orderId: payment.orderId,
          amount: payment.amountKrw,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        receipt?: { url?: string };
        message?: string;
      };
      if (!response.ok) return { ok: false, reason: body.message ?? `토스 승인 실패(HTTP ${response.status})` };
      if (body.status !== "DONE") return { ok: false, reason: `결제 상태가 ${body.status ?? "알 수 없음"} 입니다.` };
      return { ok: true, paymentKey: input.paymentKey, receiptUrl: body.receipt?.url };
    }

    const portoneSecret = pg.secretKey;
    const paymentId = input.paymentKey;
    if (!paymentId) return { ok: false, reason: "결제 ID 가 없습니다." };
    const response = await fetch(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `PortOne ${portoneSecret}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => ({}))) as {
      status?: string;
      amount?: { total?: number };
      receiptUrl?: string;
      message?: string;
    };
    if (!response.ok) return { ok: false, reason: body.message ?? `포트원 조회 실패(HTTP ${response.status})` };
    if (body.status !== "PAID") return { ok: false, reason: `결제 상태가 ${body.status ?? "알 수 없음"} 입니다.` };
    if (typeof body.amount?.total === "number" && body.amount.total !== payment.amountKrw) {
      return { ok: false, reason: "결제 금액이 주문 금액과 다릅니다." };
    }
    return { ok: true, paymentKey: paymentId, receiptUrl: body.receiptUrl };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "결제 승인 요청에 실패했습니다." };
  }
}

/* ─────────────────────────── 웹훅 ─────────────────────────── */

export interface WebhookResult {
  ok: boolean;
  message: string;
  status?: number;
}

/** 서명 검증 후 결제 상태를 반영한다. 서명이 없거나 틀리면 401. */
export function handleWebhook(
  repos: Repositories,
  rawBody: string,
  signature: string | null,
): WebhookResult {
  const pg = readPgConfig(repos);
  if (!pg.webhookSecret) return { ok: false, message: "웹훅 시크릿이 설정되지 않았습니다.", status: 503 };
  const provided = (signature ?? "").trim().toLowerCase();
  if (!provided || provided !== hmacHex(pg.webhookSecret, rawBody)) {
    return { ok: false, message: "웹훅 서명이 올바르지 않습니다.", status: 401 };
  }

  let body: { orderId?: string; status?: string; paymentKey?: string; receiptUrl?: string };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, message: "웹훅 본문을 읽지 못했습니다.", status: 400 };
  }
  if (!body.orderId) return { ok: false, message: "orderId 가 없습니다.", status: 400 };

  const payment = repos.payments.getByOrderId(body.orderId);
  if (!payment) return { ok: false, message: "주문을 찾을 수 없습니다.", status: 404 };

  if (body.status === "paid" || body.status === "DONE" || body.status === "PAID") {
    repos.payments.update(payment.id, { paymentKey: body.paymentKey ?? null, receiptUrl: body.receiptUrl ?? null });
    applyPaidOrder(repos, payment);
    return { ok: true, message: "결제 완료를 반영했습니다." };
  }
  if (body.status === "failed" || body.status === "FAILED") {
    repos.payments.update(payment.id, { status: "failed", failureReason: "PG 웹훅: 실패" });
    return { ok: true, message: "실패로 기록했습니다." };
  }
  return { ok: true, message: "반영할 상태가 아닙니다." };
}

export function pgClientConfig(repos: Repositories): { provider: PgProvider; mode: PgMode; clientKey: string; ready: boolean } {
  const pg = readPgConfig(repos);
  return { provider: pg.provider, mode: pg.mode, clientKey: pg.clientKey, ready: Boolean(pg.clientKey && pg.secretKey) };
}

export const PAYMENT_POLICY = {
  notice: "결제는 PG 승인 완료 후에만 반영됩니다. 승인되지 않은 주문은 대기로 남고 크레딧이 늘지 않습니다.",
  refund: "디지털 상품 특성상 결제 후 생성 전이라면 전액 환불, 생성이 시작된 뒤에는 사용한 크레딧을 제외하고 환불합니다.",
  credit: "요금제는 결제일부터 30일 동안 이용할 수 있고, 자동으로 다시 결제되지 않습니다. 기간이 끝나면 무료 플랜으로 돌아가며, 포함 건수는 해당 30일에만 쓸 수 있고 이월되지 않습니다.",
  termsVersion: "2026-12-09",
};

export function paymentsForOwner(repos: Repositories, ownerKey: string): Payment[] {
  return repos.payments.listByOwner(ownerKey);
}

export function budgetSummary(): number {
  return effectiveMonthlyBudgetKrw();
}
