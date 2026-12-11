"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { CreditPack, PlanDefinition } from "@/lib/domain/phase23";
import { pgModeLabel, PG_PROVIDER_LABEL, type PgMode, type PgProvider } from "@/lib/domain/payments";
import type { PublicUser } from "@/lib/domain/users";

interface PlanResponse {
  plans: PlanDefinition[];
  creditPacks: CreditPack[];
}

interface PgInfo {
  provider: PgProvider;
  mode: PgMode;
  clientKey: string;
  ready: boolean;
  blockedReason?: string | null;
  scriptUrl?: string;
  policy: { notice: string; refund: string; credit?: string; termsVersion: string };
}

interface OrderResponse {
  order: { orderId: string; itemName: string; amountKrw: number; status: string };
  pg: {
    provider: PgProvider;
    mode: PgMode;
    ready: boolean;
    clientKey: string;
    scriptUrl?: string;
    statusText?: string;
    blockedReason?: string | null;
  };
}

function won(value: number): string {
  return `${value.toLocaleString("ko-KR")}원`;
}

export default function CheckoutPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanResponse | null>(null);
  const [pg, setPg] = useState<PgInfo | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [kind, setKind] = useState<"plan" | "credit">("plan");
  const [id, setId] = useState("starter");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextKind = params.get("kind") === "credit" ? "credit" : "plan";
    setKind(nextKind);
    setId(params.get("id") || (nextKind === "plan" ? "starter" : "credit-10"));
    Promise.all([
      apiFetch<PlanResponse>("/api/plans"),
      apiFetch<PgInfo>("/api/payments/config"),
      apiFetch<{ user: PublicUser | null }>("/api/auth/me"),
    ])
      .then(([planData, pgData, me]) => {
        setPlans(planData);
        setPg(pgData);
        setUser(me.user);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "결제 정보를 불러오지 못했습니다."));
  }, []);

  const item = useMemo(() => {
    if (!plans) return null;
    if (kind === "plan") {
      const plan = plans.plans.find((entry) => entry.id === id);
      return plan
        ? { name: `${plan.name} 요금제 (월 ${plan.monthlyProjects}건)`, amount: plan.priceKrw, desc: plan.tagline }
        : null;
    }
    const pack = plans.creditPacks.find((entry) => entry.id === id);
    return pack ? { name: `추가 크레딧 ${pack.name}`, amount: pack.priceKrw, desc: `AI 상세페이지 ${pack.count}건` } : null;
  }, [plans, kind, id]);

  async function pay() {
    if (!item) return;
    if (!agreed) {
      setError("이용약관과 환불 규정에 동의해 주세요.");
      return;
    }
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/checkout?kind=${kind}&id=${id}`)}`);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<OrderResponse>("/api/payments/orders", {
        method: "POST",
        body: JSON.stringify({ itemKind: kind, itemId: id }),
      });
      setPendingOrder(created.order.orderId);

      // 주문 응답의 PG 상태를 기준으로 판단한다. 화면을 연 뒤 관리자가 키를 저장해도 바로 반영된다.
      const orderPg = created.pg;
      setPg((prev) =>
        prev ? { ...prev, provider: orderPg.provider, mode: orderPg.mode, ready: orderPg.ready, clientKey: orderPg.clientKey } : prev,
      );

      if (!orderPg.ready || !orderPg.clientKey) {
        setNotice(
          orderPg.blockedReason
            ? `${orderPg.blockedReason} (주문 ${created.order.orderId} 은 대기 상태로 저장했고, 결제·크레딧 반영은 일어나지 않았습니다.)`
            : `PG 연동 준비 중(테스트 모드)입니다. 주문 ${created.order.orderId} 은 대기 상태로 저장됐고, 결제·크레딧 반영은 일어나지 않았습니다.`,
        );
        return;
      }

      await requestProviderPayment(
        {
          provider: orderPg.provider,
          mode: orderPg.mode,
          clientKey: orderPg.clientKey,
          ready: true,
          scriptUrl: orderPg.scriptUrl ?? pg?.scriptUrl,
          policy: pg?.policy ?? { notice: "", refund: "", termsVersion: "2026-12-09" },
        },
        created.order,
        user,
        (message) => setError(message),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "결제를 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack checkout-shell" data-testid="checkout-page">
      <div className="page-head">
        <div>
          <h1>결제 확인</h1>
          <p className="muted">주문 내용과 환불 규정을 확인한 뒤 결제해 주세요. 승인 완료 후에만 크레딧이 반영됩니다.</p>
        </div>
      </div>

      {error && (
        <div className="notice notice-danger" role="alert" data-testid="checkout-error">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice notice-warn" data-testid="checkout-notice">
          {notice}
        </div>
      )}

      <div className="checkout-grid">
        <section className="card stack" data-testid="checkout-summary">
          <h2 style={{ margin: 0 }}>주문 정보</h2>
          {!item && <p className="muted">상품을 찾지 못했습니다. 요금제 화면에서 다시 선택해 주세요.</p>}
          {item && (
            <>
              <div className="checkout-item">
                <div>
                  <strong>{item.name}</strong>
                  <p className="small muted" style={{ margin: "4px 0 0" }}>{item.desc}</p>
                </div>
                <span className="checkout-amount">{won(item.amount)}</span>
              </div>
              <div className="row between small">
                <span className="muted">부가세</span>
                <span>포함</span>
              </div>
              <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <strong>결제 금액</strong>
                <strong className="checkout-amount" data-testid="checkout-total">{won(item.amount)}</strong>
              </div>
            </>
          )}

          <div className="notice notice-info small">
            <strong>{pg ? `${PG_PROVIDER_LABEL[pg.provider]} · ${pgModeLabel(pg.provider, pg.mode)}` : "PG 확인 중"}</strong>
            <p style={{ margin: "6px 0 0" }}>
              {pg?.ready
                ? "결제창이 열리고, 승인 결과를 서버에서 다시 확인한 뒤에만 반영합니다."
                : (pg?.blockedReason ?? "아직 PG 키가 등록되지 않았습니다. 결제 버튼을 눌러도 실제 결제·크레딧 반영은 되지 않습니다.")}
            </p>
          </div>

          <label className="row" style={{ alignItems: "flex-start", gap: 10 }}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
              style={{ width: 20, height: 20, marginTop: 2 }}
              data-testid="checkout-agree"
            />
            <span className="small">
              이용약관과 환불 규정에 동의합니다. {pg?.policy.refund ?? "디지털 상품 특성상 생성 전에는 전액 환불됩니다."}
            </span>
          </label>

          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary btn-lg" onClick={pay} disabled={busy || !item} data-testid="checkout-pay">
              {busy ? "처리 중…" : user ? "결제하기" : "로그인하고 결제"}
            </button>
            <a className="btn btn-lg" href="/plans">
              요금제로 돌아가기
            </a>
          </div>
          {pendingOrder && (
            <p className="small muted" data-testid="checkout-order-id">
              주문번호: {pendingOrder}
            </p>
          )}
          {!user && (
            <p className="small muted">
              결제·크레딧은 계정에 묶입니다. <a href={`/login?next=${encodeURIComponent(`/checkout?kind=${kind}&id=${id}`)}`}>로그인</a>하거나
              회원가입해 주세요.
            </p>
          )}
        </section>

        <aside className="card stack" data-testid="checkout-policy">
          <h2 style={{ margin: 0 }}>결제 전 확인</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
            <li>결제 승인 전에는 크레딧이 늘지 않습니다.</li>
            <li>카피 수정·텍스트 편집·내 사진 배치는 결제와 무관하게 0크레딧입니다.</li>
            <li>{pg?.policy.refund ?? "생성 전에는 전액 환불, 생성 후에는 사용한 크레딧을 제외하고 환불합니다."}</li>
            <li>{pg?.policy.credit ?? "월 제공 크레딧은 해당 결제 주기에만 사용할 수 있으며 다음 달로 이월되지 않습니다."}</li>
            <li>현재는 PG 키가 없으면 결제창을 열지 않고 “테스트 준비” 상태로 남깁니다.</li>
          </ul>
          <p className="small muted">약관 버전 {pg?.policy.termsVersion ?? "2026-12-09"} · 문의: 고객센터</p>
        </aside>
      </div>
    </div>
  );
}

async function loadScript(src: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) return resolve();
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("결제 모듈을 불러오지 못했습니다."));
    document.head.appendChild(script);
  });
}

interface OrderedItem {
  orderId: string;
  itemName: string;
  amountKrw: number;
}

/** 나이스페이먼츠 goodsName 은 40바이트 제한이라 바이트 단위로 자른다. */
function goodsName(value: string): string {
  const encoder = new TextEncoder();
  let bytes = 0;
  let out = "";
  for (const char of value) {
    const size = encoder.encode(char).length;
    if (bytes + size > 40) break;
    bytes += size;
    out += char;
  }
  return out || "이용권";
}

async function requestProviderPayment(
  pg: PgInfo,
  order: OrderedItem,
  user: { name?: string | null; email?: string | null } | null,
  onError: (message: string) => void,
) {
  if (pg.provider === "nicepay") {
    // 서버 승인 모델: 결제창 인증 뒤 returnUrl(POST) 에서 금액·서명을 검증하고 승인한다.
    const scriptUrl = pg.scriptUrl || "https://pay.nicepay.co.kr/v1/js/";
    await loadScript(scriptUrl);
    const AUTHNICE = (window as unknown as { AUTHNICE?: { requestPay: (options: Record<string, unknown>) => void } }).AUTHNICE;
    if (!AUTHNICE?.requestPay) throw new Error("나이스페이먼츠 결제 모듈을 초기화하지 못했습니다.");
    AUTHNICE.requestPay({
      clientId: pg.clientKey,
      method: "card",
      orderId: order.orderId,
      amount: order.amountKrw,
      goodsName: goodsName(order.itemName),
      returnUrl: `${window.location.origin}/api/payments/nicepay/return`,
      buyerName: user?.name ?? undefined,
      buyerEmail: user?.email ?? undefined,
      fnError: (result: { errorMsg?: string; errorCode?: string }) => {
        onError(
          result?.errorMsg
            ? `결제창을 열지 못했습니다: ${result.errorMsg}${result.errorCode ? ` (${result.errorCode})` : ""}`
            : "결제창을 열지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
      },
    });
    return;
  }

  if (pg.provider === "toss") {
    await loadScript("https://js.tosspayments.com/v1/payment");
    const TossPayments = (window as unknown as { TossPayments?: (key: string) => unknown }).TossPayments;
    if (!TossPayments) throw new Error("토스 결제 모듈을 초기화하지 못했습니다.");
    const toss = TossPayments(pg.clientKey) as {
      requestPayment: (method: string, options: Record<string, unknown>) => Promise<void>;
    };
    await toss.requestPayment("카드", {
      amount: order.amountKrw,
      orderId: order.orderId,
      orderName: order.itemName,
      successUrl: `${window.location.origin}/checkout/complete?orderId=${encodeURIComponent(order.orderId)}`,
      failUrl: `${window.location.origin}/checkout?kind=plan&id=starter&failed=1`,
    });
    return;
  }
  await loadScript("https://cdn.portone.io/v2/browser-sdk.js");
  const PortOne = (window as unknown as { PortOne?: { requestPayment: (options: Record<string, unknown>) => Promise<unknown> } }).PortOne;
  if (!PortOne) throw new Error("포트원 결제 모듈을 초기화하지 못했습니다.");
  await PortOne.requestPayment({
    storeId: pg.clientKey,
    channelKey: pg.clientKey,
    paymentId: order.orderId,
    orderName: order.itemName,
    totalAmount: order.amountKrw,
    currency: "KRW",
    payMethod: "CARD",
    redirectUrl: `${window.location.origin}/checkout/complete?orderId=${encodeURIComponent(order.orderId)}`,
  });
}
