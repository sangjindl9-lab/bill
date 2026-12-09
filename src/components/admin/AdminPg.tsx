"use client";

import { useState } from "react";

export interface PgStatusView {
  provider: "toss" | "portone";
  providerLabel: string;
  mode: "test" | "live";
  modeLabel: string;
  configured: boolean;
  statusText: string;
  clientKeyMasked: string;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  updatedAt: string | null;
}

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
    provider: "toss" | "portone";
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

  return (
    <section className="card stack" data-testid="admin-pg">
      <h2 style={{ margin: 0 }}>PG 연결</h2>
      <div className={`notice ${pg.configured ? "notice-ok" : "notice-warn"} small`} data-testid="pg-status">
        <strong>{pg.statusText}</strong>
        <p style={{ margin: "6px 0 0" }}>
          {pg.configured
            ? `${pg.providerLabel} ${pg.modeLabel} · Client ${pg.clientKeyMasked} · Secret ${pg.hasSecretKey ? "저장됨" : "없음"} · Webhook ${pg.hasWebhookSecret ? "저장됨" : "없음"}`
            : "키를 등록하기 전에는 결제창을 열지 않고, 결제 승인을 흉내 내지 않습니다."}
        </p>
      </div>

      <div className="admin-form">
        <label className="field">
          <span>PG사</span>
          <select
            value={form.provider}
            onChange={(event) => setForm({ ...form, provider: event.target.value as "toss" | "portone" })}
            data-testid="pg-provider"
          >
            <option value="toss">토스페이먼츠</option>
            <option value="portone">포트원(PortOne)</option>
          </select>
        </label>
        <label className="field">
          <span>모드</span>
          <select
            value={form.mode}
            onChange={(event) => setForm({ ...form, mode: event.target.value as "test" | "live" })}
            data-testid="pg-mode"
          >
            <option value="test">테스트 모드</option>
            <option value="live">실운영 모드</option>
          </select>
        </label>
        <label className="field">
          <span>Client Key {pg.clientKeyMasked && <em className="muted small">저장됨 {pg.clientKeyMasked}</em>}</span>
          <input
            type="text"
            value={form.clientKey}
            onChange={(event) => setForm({ ...form, clientKey: event.target.value })}
            placeholder="새 키를 넣을 때만 입력 (비우면 유지)"
            data-testid="pg-client-key"
          />
        </label>
        <label className="field">
          <span>Secret Key</span>
          <input
            type="password"
            value={form.secretKey}
            onChange={(event) => setForm({ ...form, secretKey: event.target.value })}
            placeholder="비우면 기존 값 유지"
            data-testid="pg-secret-key"
          />
        </label>
        <label className="field">
          <span>Webhook Secret</span>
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
      <div className="notice notice-info small">
        <strong>웹훅</strong>
        <p style={{ margin: "6px 0 0" }}>
          주소: <code>/api/payments/webhook</code> · 서명 헤더 <code>x-ndp-signature</code> = HMAC-SHA256(webhook secret, 본문)
        </p>
        <p style={{ margin: "4px 0 0" }}>환불은 매출·결제 탭에서 처리하며, PG가 연동된 경우에만 실제 취소 요청을 보냅니다.</p>
      </div>
    </section>
  );
}
