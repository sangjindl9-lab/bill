import { createHash, randomUUID } from "node:crypto";
import { config, effectiveMonthlyBudgetKrw } from "@/lib/config";
import {
  EMPTY_PG_CONFIG,
  PG_PROVIDER_LABEL,
  pgModeLabel,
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

/** 나이스페이먼츠 결제창 JS SDK (샌드박스·운영 공통) */
export const NICEPAY_JS_SDK_URL = "https://pay.nicepay.co.kr/v1/js/";
/** 나이스페이먼츠 승인·취소 API 호스트 — 테스트 키는 sandbox-api 로 간다. */
export function nicepayApiBase(mode: PgMode): string {
  return mode === "live" ? "https://api.nicepay.co.kr" : "https://sandbox-api.nicepay.co.kr";
}

/** Authorization: Basic Base64(clientKey + ":" + secretKey) */
export function nicepayBasicAuth(clientKey: string, secretKey: string): string {
  return `Basic ${Buffer.from(`${clientKey}:${secretKey}`).toString("base64")}`;
}

/**
 * 인증 응답 위변조 검증값 — hex(sha256(authToken + clientId + amount + SecretKey)).
 * amount 는 나이스페이먼츠가 돌려준 문자열 그대로 넣어야 한다.
 */
export function nicepayAuthSignature(input: {
  authToken: string;
  clientId: string;
  amount: string;
  secretKey: string;
}): string {
  return createHash("sha256")
    .update(`${input.authToken}${input.clientId}${input.amount}${input.secretKey}`)
    .digest("hex");
}

export function readPgConfig(repos: Repositories): PgConfig {
  const raw = repos.settings.get(PG_SETTINGS_KEY);
  if (!raw) return { ...EMPTY_PG_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<PgConfig>;
    return {
      provider:
        parsed.provider === "nicepay" ? "nicepay" : parsed.provider === "portone" ? "portone" : "toss",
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
  /** 키는 저장됐지만 종류와 모드가 어긋나 결제창을 열 수 없는 이유 (없으면 null) */
  blockedReason: string | null;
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
  const modeLabel = pgModeLabel(pg.provider, pg.mode);
  const blockedReason = pgBlockedReason(pg);
  return {
    provider: pg.provider,
    providerLabel: PG_PROVIDER_LABEL[pg.provider],
    mode: pg.mode,
    modeLabel,
    configured,
    statusText:
      blockedReason ??
      (configured
        ? `${PG_PROVIDER_LABEL[pg.provider]} ${modeLabel} · 키 저장됨`
        : (partialKeyNotice(pg) ?? pubkeyNotice(pg.provider))),
    blockedReason,
    clientKeyMasked: mask(pg.clientKey),
    hasSecretKey: Boolean(pg.secretKey),
    hasWebhookSecret: Boolean(pg.webhookSecret),
    updatedAt: pg.updatedAt,
    checkoutReady: configured && !blockedReason,
  };
}

/** 나이스페이먼츠 clientId 접두사 — R1_·R2_ 는 운영, S2_ 는 샌드박스. 다른 PG·형식 불명이면 null. */
export function pgKeyMode(clientKey: string): PgMode | null {
  if (/^R[12]_/i.test(clientKey)) return "live";
  if (/^S2_/i.test(clientKey)) return "test";
  return null;
}

/**
 * 키 종류와 모드가 어긋났는지 본다.
 * 운영 키를 샌드박스 모드로 두면 결제창은 실제 결제창이 열리는데 승인 API 는 샌드박스로 가서
 * 승인이 실패한다. 반대로 테스트 키를 운영 모드로 두면 승인이 되지 않는다. 둘 다 막고 이유를 보여 준다.
 */
export function pgBlockedReason(pg: PgConfig): string | null {
  if (!pg.clientKey || !pg.secretKey) return null;
  const keyMode = pgKeyMode(pg.clientKey);
  if (!keyMode || keyMode === pg.mode) return null;
  if (keyMode === "live") {
    return "운영(R2_) Client Key가 등록돼 있지만 모드가 샌드박스(테스트)입니다. 이대로면 실제 결제창이 열리고 승인이 실패하므로 결제를 막았습니다. 실제 결제를 받으려면 모드를 '운영 모드'로 바꿔 저장하고, 테스트만 하려면 테스트 상점의 S2_ 키를 넣어 주세요.";
  }
  return "샌드박스(S2_) Client Key가 등록돼 있지만 모드가 운영입니다. 테스트 키로는 승인이 되지 않으므로 모드를 '샌드박스(테스트) 모드'로 바꾸거나 운영 상점의 R2_ 키를 넣어 주세요.";
}

/** 둘 중 하나만 저장된 경우 — 왜 결제창이 안 열리는지 화면에 그대로 알려 준다. */
function partialKeyNotice(pg: PgConfig): string | null {
  if (pg.clientKey === pg.secretKey) return null; // 둘 다 있거나 둘 다 없음
  const missing = [!pg.clientKey ? "Client Key" : null, !pg.secretKey ? "Secret Key" : null]
    .filter(Boolean)
    .join("·");
  return `${PG_PROVIDER_LABEL[pg.provider]} ${pgModeLabel(pg.provider, pg.mode)} · ${missing}가 없어 결제창을 열 수 없습니다`;
}

function pubkeyNotice(provider: PgProvider): string {
  if (provider === "nicepay") {
    return "미연동(테스트 준비) — 나이스페이먼츠 Client Key·Secret Key를 등록하면 결제창을 열 수 있습니다.";
  }
  return "미연동(테스트 준비) — PG 키를 등록하면 결제창을 열 수 있습니다.";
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
  const provider: PgProvider =
    input.provider === "nicepay" || input.provider === "portone" || input.provider === "toss"
      ? input.provider
      : current.provider;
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
    if (pg.provider === "nicepay") {
      const tid = input.paymentKey;
      if (!tid) return { ok: false, reason: "거래 ID(tid)가 없습니다." };
      return await approveNicepayPayment(pg, payment, tid);
    }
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

/* ─────────────────── 나이스페이먼츠 (Server 승인 모델) ─────────────────── */

/** 결제창이 returnUrl 로 POST 하는 인증 응답 (application/x-www-form-urlencoded) */
export interface NicepayAuthResponse {
  authResultCode?: string;
  authResultMsg?: string;
  tid?: string;
  clientId?: string;
  orderId?: string;
  amount?: string;
  authToken?: string;
  signature?: string;
  isBill?: string;
}

/**
 * 승인 API — POST {sandbox-}api.nicepay.co.kr/v1/payments/{tid}.
 * 바디의 amount 는 우리 DB 주문 금액만 넣는다(응답으로 받은 금액을 그대로 돌려쓰지 않는다).
 */
export async function approveNicepayPayment(pg: PgConfig, payment: Payment, tid: string): Promise<VerifyResult> {
  try {
    const response = await fetch(`${nicepayApiBase(pg.mode)}/v1/payments/${encodeURIComponent(tid)}`, {
      method: "POST",
      headers: {
        Authorization: nicepayBasicAuth(pg.clientKey, pg.secretKey),
        "Content-Type": "application/json;charset=utf-8",
      },
      body: JSON.stringify({ amount: payment.amountKrw }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await response.json().catch(() => ({}))) as {
      resultCode?: string;
      resultMsg?: string;
      status?: string;
      amount?: number;
      orderId?: string;
      receiptUrl?: string | null;
    };
    if (!response.ok) {
      return { ok: false, reason: body.resultMsg ?? `나이스페이먼츠 승인 실패(HTTP ${response.status})` };
    }
    if (body.resultCode !== "0000") {
      return { ok: false, reason: `${body.resultMsg ?? "나이스페이먼츠 승인 실패"} (${body.resultCode ?? "?"})` };
    }
    if (body.status !== "paid") return { ok: false, reason: `결제 상태가 ${body.status ?? "알 수 없음"} 입니다.` };
    if (typeof body.amount === "number" && body.amount !== payment.amountKrw) {
      return { ok: false, reason: "승인된 금액이 주문 금액과 다릅니다." };
    }
    if (body.orderId && body.orderId !== payment.orderId) {
      return { ok: false, reason: "승인된 주문번호가 주문 정보와 다릅니다." };
    }
    return { ok: true, paymentKey: tid, receiptUrl: body.receiptUrl ?? undefined };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "나이스페이먼츠 승인 요청에 실패했습니다." };
  }
}

export interface NicepayCompleteResult {
  ok: boolean;
  code: string;
  message: string;
  orderId: string | null;
  payment: Payment | null;
}

/**
 * 결제창 인증 응답(returnUrl POST) → 금액·주문번호·signature 검증 → 승인 API.
 * 어떤 경우에도 "승인 없는 완료"로 꾸미지 않는다. 승인 성공일 때만 applyPaidOrder 로 크레딧·플랜을 반영한다.
 */
export async function completeNicepayPayment(
  repos: Repositories,
  params: NicepayAuthResponse,
  approver?: (pg: PgConfig, payment: Payment, tid: string) => Promise<VerifyResult>,
): Promise<NicepayCompleteResult> {
  const orderId = (params.orderId ?? "").trim();
  if (!orderId) {
    return { ok: false, code: "order_id_missing", message: "주문번호가 전달되지 않았습니다.", orderId: null, payment: null };
  }
  const payment = repos.payments.getByOrderId(orderId);
  if (!payment) {
    return { ok: false, code: "order_not_found", message: "주문을 찾을 수 없습니다.", orderId, payment: null };
  }
  if (payment.status === "paid") {
    return { ok: true, code: "already_paid", message: "이미 승인된 주문입니다.", orderId, payment };
  }

  const pg = readPgConfig(repos);
  if (pg.provider !== "nicepay" || !pg.clientKey || !pg.secretKey) {
    return {
      ok: false,
      code: "pg_not_configured",
      message: "나이스페이먼츠 키가 등록되지 않아 결제를 승인하지 않았습니다.",
      orderId,
      payment,
    };
  }

  const fail = (code: string, reason: string): NicepayCompleteResult => {
    repos.payments.update(payment.id, { status: "failed", failureReason: reason });
    return { ok: false, code, message: reason, orderId, payment: repos.payments.get(payment.id) ?? payment };
  };

  if ((params.authResultCode ?? "") !== "0000") {
    return fail(
      "auth_failed",
      `결제창 인증에 실패했습니다: ${params.authResultMsg ?? params.authResultCode ?? "알 수 없는 오류"}`,
    );
  }

  const amountRaw = params.amount === undefined || params.amount === null ? "" : String(params.amount).trim();
  const amountNumber = Number(amountRaw.replace(/,/g, ""));
  if (!amountRaw || !Number.isFinite(amountNumber) || amountNumber !== payment.amountKrw) {
    return fail(
      "amount_mismatch",
      `결제 금액이 주문 금액과 다릅니다 (주문 ${payment.amountKrw.toLocaleString("ko-KR")}원 / 응답 ${amountRaw || "없음"}).`,
    );
  }

  if (params.clientId && params.clientId !== pg.clientKey) {
    return fail("client_mismatch", "결제창 응답의 가맹점 키(clientId)가 저장된 값과 다릅니다.");
  }

  if (params.authToken && params.signature) {
    const expected = nicepayAuthSignature({
      authToken: params.authToken,
      clientId: params.clientId ?? pg.clientKey,
      amount: amountRaw,
      secretKey: pg.secretKey,
    });
    if (expected.toLowerCase() !== params.signature.trim().toLowerCase()) {
      return fail("signature_mismatch", "결제 응답의 위변조 검증(signature)이 일치하지 않습니다.");
    }
  }

  const tid = (params.tid ?? "").trim();
  if (!tid) return fail("tid_missing", "거래 ID(tid)가 전달되지 않았습니다.");

  const result = await (approver ?? approveNicepayPayment)(pg, payment, tid);
  if (!result.ok) return fail("approve_failed", result.reason ?? "결제 승인에 실패했습니다.");

  repos.payments.update(payment.id, { paymentKey: result.paymentKey ?? tid, receiptUrl: result.receiptUrl ?? null });
  applyPaidOrder(repos, { ...payment, paymentKey: result.paymentKey ?? tid });
  return {
    ok: true,
    code: "paid",
    message: "결제가 승인되어 요금제·크레딧에 반영했습니다.",
    orderId,
    payment: repos.payments.get(payment.id) ?? { ...payment, status: "paid" },
  };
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

export function pgClientConfig(repos: Repositories): {
  provider: PgProvider;
  mode: PgMode;
  clientKey: string;
  ready: boolean;
  blockedReason: string | null;
} {
  const pg = readPgConfig(repos);
  const blockedReason = pgBlockedReason(pg);
  const ready = Boolean(pg.clientKey && pg.secretKey) && !blockedReason;
  return {
    provider: pg.provider,
    mode: pg.mode,
    // 준비되지 않았으면 키를 내보내지 않는다(막힌 이유가 있어도 결제창을 열지 않는다).
    clientKey: ready ? pg.clientKey : "",
    ready,
    blockedReason,
  };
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
