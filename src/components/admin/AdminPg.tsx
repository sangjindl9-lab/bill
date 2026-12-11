"use client";

import { useState } from "react";

export interface PgStatusView {
  provider: "nicepay" | "toss" | "portone";
  providerLabel: string;
  mode: "test" | "live";
  modeLabel: string;
  configured: boolean;
  statusText: string;
  blockedReason?: string | null;
  clientKeyMasked: string;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  updatedAt: string | null;
}

type Provider = "nicepay" | "toss" | "portone";

const PROVIDER_OPTIONS: { value: Provider; label: string }[] = [
  { value: "nicepay", label: "나이스페이먼츠 (직접 연동)" },
  { value: "toss", label: "토스페이먼츠 (이전 연동)" },
  { value: "portone", label: "포트원(PortOne) (이전 연동)" },
];

export default function AdminPg({
  pg,
  busy,
  onSave,
}: {
  pg: PgStatusView;
  busy: boolean;
  onSave: (form: { provider: string; mode: string; clientKey: string; secretKey: string; webhookSecret: string }) => void;
}) {
  const [form, setForm] = useState<{
    provider: Provider;
    mode: "test" | "live";
    clientKey: string;
    secretKey: string;
    webhookSecret: string;
  }>({
    provider: pg.provider,
    mode: pg.mode,
    clientKey: "",
    secretKey: "",
    webhookSecret: "",
  });

  const isNicepay = form.provider === "nicepay";

  return (
    <section className="card stack" data-testid="admin-pg">
      <h2 style={{ margin: 0 }}>PG 연결</h2>
      <div
        className={`notice ${pg.configured && !pg.blockedReason ? "notice-ok" : "notice-warn"} small`}
        data-testid="pg-status"
      >
        <strong>{pg.statusText}</strong>
        <p style={{ margin: "6px 0 0" }}>
          {pg.blockedReason
            ? `Client ${pg.clientKeyMasked} · Secret ${pg.hasSecretKey ? "저장됨" : "없음"} — 키는 저장돼 있지만 위 이유로 결제창을 열지 않습니다.`
            : pg.configured
              ? `${pg.providerLabel} ${pg.modeLabel} · Client ${pg.clientKeyMasked} · Secret ${pg.hasSecretKey ? "저장됨" : "없음"} · Webhook ${pg.hasWebhookSecret ? "저장됨" : "없음"}`
              : "키를 등록하기 전에는 결제창을 열지 않고, 결제 승인을 흉내 내지 않습니다. 주문은 대기로만 저장됩니다."}
        </p>
      </div>

      <div className="admin-form">
        <label className="field">
          <span>PG사</span>
          <select
            value={form.provider}
            onChange={(event) => setForm({ ...form, provider: event.target.value as Provider })}
            data-testid="pg-provider"
          >
            {PROVIDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>모드</span>
          <select
            value={form.mode}
            onChange={(event) => setForm({ ...form, mode: event.target.value as "test" | "live" })}
            data-testid="pg-mode"
          >
            <option value="test">{isNicepay ? "샌드박스(테스트) 모드" : "테스트 모드"}</option>
            <option value="live">{isNicepay ? "운영 모드" : "실운영 모드"}</option>
          </select>
        </label>
        <label className="field">
          <span>
            {isNicepay ? "Client Key (clientId)" : "Client Key"}{" "}
            {pg.clientKeyMasked && <em className="muted small">저장됨 {pg.clientKeyMasked}</em>}
          </span>
          <input
            type="text"
            value={form.clientKey}
            onChange={(event) => setForm({ ...form, clientKey: event.target.value })}
            placeholder={
              isNicepay
                ? "나이스페이먼츠 개발정보의 Client Key (샌드박스 S2_… / 운영 R2_…)"
                : "새 키를 넣을 때만 입력 (비우면 유지)"
            }
            data-testid="pg-client-key"
          />
        </label>
        <label className="field">
          <span>Secret Key {isNicepay && <em className="muted small">Basic 인증 방식 키</em>}</span>
          <input
            type="password"
            value={form.secretKey}
            onChange={(event) => setForm({ ...form, secretKey: event.target.value })}
            placeholder={isNicepay ? "나이스페이먼츠 개발정보의 Secret Key (Basic 인증)" : "비우면 기존 값 유지"}
            data-testid="pg-secret-key"
          />
        </label>
        <label className="field">
          <span>
            Webhook Secret {isNicepay && <em className="muted small">선택 — 카드 결제는 returnUrl 승인으로 충분</em>}
          </span>
          <input
            type="password"
            value={form.webhookSecret}
            onChange={(event) => setForm({ ...form, webhookSecret: event.target.value })}
            placeholder="비우면 기존 값 유지"
            data-testid="pg-webhook-secret"
          />
        </label>
      </div>
      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            onSave(form);
            setForm({ ...form, clientKey: "", secretKey: "", webhookSecret: "" });
          }}
          disabled={busy}
          data-testid="pg-save"
        >
          {busy ? "저장 중…" : "PG 설정 저장"}
        </button>
        <span className="small muted">키는 저장 후 마스킹되어 표시되고, 화면·로그에 평문으로 남지 않습니다.</span>
      </div>

      {isNicepay ? (
        <div className="notice notice-info small" data-testid="pg-nicepay-guide">
          <strong>나이스페이먼츠 연동 정보</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.8 }}>
            <li>
              키 발급: 나이스페이먼츠 가맹점 관리자 → <b>개발정보 → KEY 정보</b>. Client Key 는 반드시 <b>Server 승인</b>{" "}
              유형, Secret Key 는 <b>Basic 인증</b> 유형으로 발급해야 합니다.
            </li>
            <li>
              결제창: <code>https://pay.nicepay.co.kr/v1/js/</code> 의 <code>AUTHNICE.requestPay()</code> (결제수단 card)
            </li>
            <li>
              인증 응답(returnUrl): <code>/api/payments/nicepay/return</code> — 금액·주문번호·signature{" "}
              <code>hex(sha256(authToken+clientId+amount+SecretKey))</code> 를 서버에서 검증한 뒤 승인 API 를 호출합니다.
            </li>
            <li>
              승인 API: <code>{form.mode === "live" ? "https://api.nicepay.co.kr" : "https://sandbox-api.nicepay.co.kr"}/v1/payments/&#123;tid&#125;</code>{" "}
              (Basic 인증, 바디 amount 는 우리 주문 금액)
            </li>
            <li>샌드박스 모드는 실제 청구가 없고 임의의 승인 응답이 옵니다. 운영 전환 시 Client/Secret Key 와 모드를 함께 바꿔 주세요.</li>
          </ul>
        </div>
      ) : (
        <div className="notice notice-info small">
          <strong>웹훅</strong>
          <p style={{ margin: "6px 0 0" }}>
            주소: <code>/api/payments/webhook</code> · 서명 헤더 <code>x-ndp-signature</code> = HMAC-SHA256(webhook secret, 본문)
          </p>
        </div>
      )}
      <div className="notice notice-info small">
        <p style={{ margin: 0 }}>환불은 매출·결제 탭에서 처리하며, PG가 연동된 경우에만 실제 카드사 취소 요청을 보냅니다.</p>
      </div>
    </section>
  );
}
