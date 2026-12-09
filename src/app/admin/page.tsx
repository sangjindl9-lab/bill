"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import { PAYMENT_STATUS_LABEL, type Payment } from "@/lib/domain/payments";

interface Member {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  planId: string;
  planName: string;
  projects: number;
  projectsThisMonth: number;
  monthlyLimit: number;
  creditBonus: number;
  remaining: number;
  ownerKey: string;
}

interface Overview {
  stats: {
    users: number;
    activeUsers: number;
    suspendedUsers: number;
    projects: number;
    projectsThisMonth: number;
    aiImagesThisMonth: number;
    aiCostKrw: number;
    monthlyBudgetKrw: number;
    budgetPercent: number;
    revenueKrw: number;
    payments: number;
  };
  members: Member[];
  recentProjects: { id: string; title: string; memberName: string | null; memberEmail: string | null; status: string; createdAt: string }[];
  payments: Payment[];
  plans: { id: string; name: string; monthlyProjects: number; priceKrw: number }[];
  pg: {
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
  };
  paymentPolicy: { notice: string; refund: string; termsVersion: string };
}

type Tab = "dashboard" | "members" | "pg" | "payments";

function won(value: number): string {
  return `${value.toLocaleString("ko-KR")}원`;
}

export default function AdminPage() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [search, setSearch] = useState("");
  const [pgForm, setPgForm] = useState({ provider: "toss", mode: "test", clientKey: "", secretKey: "", webhookSecret: "" });
  const [pgNotice, setPgNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      // 먼저 세션 여부만 확인한다 — 로그인 전에 보호된 API 를 불러 401 을 남기지 않는다.
      const session = await apiFetch<{ admin: boolean }>("/api/admin/login");
      if (!session.admin) {
        setAdmin(false);
        return;
      }
      const overview = await apiFetch<Overview>("/api/admin/overview");
      setData(overview);
      setPgForm((current) => ({ ...current, provider: overview.pg.provider, mode: overview.pg.mode }));
      setAdmin(true);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAdmin(false);
      } else {
        setError(err instanceof Error ? err.message : "관리자 정보를 불러오지 못했습니다.");
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function login() {
    setBusy(true);
    setLoginError(null);
    try {
      await apiFetch("/api/admin/login", { method: "POST", body: JSON.stringify({ id, password }) });
      setPassword("");
      await load();
    } catch (err) {
      setLoginError(err instanceof ApiError ? err.message : "로그인하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await apiFetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    setAdmin(false);
    setData(null);
  }

  async function patchMember(memberId: string, patch: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/users/${memberId}`, { method: "PATCH", body: JSON.stringify(patch) });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "회원 정보를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function savePg() {
    setBusy(true);
    setPgNotice(null);
    setError(null);
    try {
      const result = await apiFetch<{ pg: Overview["pg"] }>("/api/admin/pg", { method: "PUT", body: JSON.stringify(pgForm) });
      setPgNotice(`${result.pg.statusText}`);
      setPgForm((current) => ({ ...current, clientKey: "", secretKey: "", webhookSecret: "" }));
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PG 설정을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const members = useMemo(() => {
    if (!data) return [];
    const keyword = search.trim().toLowerCase();
    if (!keyword) return data.members;
    return data.members.filter(
      (member) => member.email.toLowerCase().includes(keyword) || member.name.toLowerCase().includes(keyword),
    );
  }, [data, search]);

  const memberByOwner = useMemo(() => new Map((data?.members ?? []).map((member) => [member.ownerKey, member])), [data]);

  if (admin === null) {
    return (
      <div className="auth-shell">
        <p className="muted">관리자 화면을 준비하는 중입니다…</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="auth-shell" data-testid="admin-login">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">누</span>
            <div>
              <strong>관리자 로그인</strong>
              <p className="small muted">회원·결제·PG 설정은 관리자만 볼 수 있습니다.</p>
            </div>
          </div>
          {loginError && (
            <div className="notice notice-danger" role="alert" data-testid="admin-login-error">
              {loginError}
            </div>
          )}
          <div className="stack">
            <label className="field">
              <span>관리자 ID</span>
              <input type="text" value={id} onChange={(event) => setId(event.target.value)} data-testid="admin-login-id" autoComplete="username" />
            </label>
            <label className="field">
              <span>비밀번호</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                data-testid="admin-login-password"
                autoComplete="current-password"
              />
            </label>
            <button type="button" className="btn btn-primary btn-lg" onClick={login} disabled={busy} data-testid="admin-login-submit">
              {busy ? "확인 중…" : "로그인"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stats = data?.stats;

  return (
    <div className="stack admin-shell" data-testid="admin-dashboard">
      <div className="row between" style={{ flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>관리자</h1>
          <p className="muted small" style={{ margin: "4px 0 0" }}>회원·크레딧·요금제·결제를 한 화면에서 관리합니다.</p>
        </div>
        <button type="button" className="btn btn-small" onClick={logout}>로그아웃</button>
      </div>

      {error && <div className="notice notice-danger" role="alert" data-testid="admin-error">{error}</div>}

      <div className="admin-tabs" role="tablist">
        {[
          ["dashboard", "대시보드"],
          ["members", "회원 관리"],
          ["pg", "PG 연결"],
          ["payments", "결제 내역"],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "is-active" : ""}
            onClick={() => setTab(key as Tab)}
            data-testid={`admin-tab-${key}`}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === "dashboard" || tab === "members") && stats && (
        <div className="admin-stats" data-testid="admin-stats">
          <div className="admin-stat">
            <span>전체 회원</span>
            <strong>{stats.users}</strong>
            <em>활성 {stats.activeUsers} · 정지 {stats.suspendedUsers}</em>
          </div>
          <div className="admin-stat">
            <span>전체 프로젝트</span>
            <strong>{stats.projects}</strong>
            <em>이번 달 {stats.projectsThisMonth}건</em>
          </div>
          <div className="admin-stat">
            <span>이번 달 AI 생성</span>
            <strong>{stats.aiImagesThisMonth}</strong>
            <em>예상 비용 {won(stats.aiCostKrw)}</em>
          </div>
          <div className="admin-stat">
            <span>월 예산 사용률</span>
            <strong>{stats.budgetPercent}%</strong>
            <em>상한 {stats.monthlyBudgetKrw > 0 ? won(stats.monthlyBudgetKrw) : "미설정"}</em>
            <div className="admin-bar"><i style={{ width: `${Math.min(100, stats.budgetPercent)}%` }} /></div>
          </div>
          <div className="admin-stat">
            <span>누적 결제</span>
            <strong>{won(stats.revenueKrw)}</strong>
            <em>결제 {stats.payments}건</em>
          </div>
        </div>
      )}

      {tab === "dashboard" && data && (
        <section className="card stack" data-testid="admin-recent">
          <h2 style={{ margin: 0 }}>최근 생성 프로젝트</h2>
          <div className="admin-table">
            <div className="admin-row head">
              <span>상품</span><span>회원</span><span>상태</span><span>생성</span>
            </div>
            {data.recentProjects.map((project) => (
              <div className="admin-row" key={project.id}>
                <span><a href={`/projects/${project.id}`}>{project.title}</a></span>
                <span>{project.memberEmail ?? "게스트"}</span>
                <span>{project.status}</span>
                <span className="muted small">{formatDate(project.createdAt)}</span>
              </div>
            ))}
            {data.recentProjects.length === 0 && <p className="muted small">아직 프로젝트가 없습니다.</p>}
          </div>
        </section>
      )}

      {tab === "members" && (
        <section className="card stack" data-testid="admin-members">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0 }}>회원 관리 ({members.length})</h2>
            <input
              type="search"
              placeholder="이메일·이름 검색"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{ maxWidth: 260 }}
              data-testid="admin-member-search"
            />
          </div>
          <div className="admin-table members">
            <div className="admin-row head">
              <span>회원</span><span>요금제</span><span>크레딧</span><span>프로젝트</span><span>상태</span><span>관리</span>
            </div>
            {members.map((member) => (
              <div className="admin-row" key={member.id} data-testid={`member-row-${member.id}`}>
                <span>
                  <strong>{member.name}</strong>
                  <em className="small muted">{member.email}</em>
                  <em className="small muted">가입 {formatDate(member.createdAt)}</em>
                </span>
                <span>
                  <select
                    value={member.planId}
                    onChange={(event) => patchMember(member.id, { planId: event.target.value })}
                    disabled={busy}
                    data-testid={`member-plan-${member.id}`}
                  >
                    {(data?.plans ?? []).map((plan) => (
                      <option key={plan.id} value={plan.id}>{plan.name}</option>
                    ))}
                  </select>
                </span>
                <span>
                  <strong>{member.remaining}건</strong>
                  <em className="small muted">월 {member.monthlyLimit} · 보너스 {member.creditBonus}</em>
                </span>
                <span>{member.projects}개<em className="small muted">이번 달 {member.projectsThisMonth}</em></span>
                <span>
                  <span className={`chip ${member.status === "active" ? "chip-approved" : "chip-block"}`}>
                    {member.status === "active" ? "활성" : "정지"}
                  </span>
                </span>
                <span className="admin-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => patchMember(member.id, { creditDelta: 1 })}
                    data-testid={`member-credit-plus-${member.id}`}
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => patchMember(member.id, { creditDelta: 10 })}
                    data-testid={`member-credit-plus10-${member.id}`}
                  >
                    +10
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => patchMember(member.id, { creditDelta: -1 })}
                    data-testid={`member-credit-minus-${member.id}`}
                  >
                    −1
                  </button>
                  <button
                    type="button"
                    className={`btn btn-small ${member.status === "active" ? "btn-danger" : ""}`}
                    disabled={busy}
                    onClick={() => patchMember(member.id, { status: member.status === "active" ? "suspended" : "active" })}
                    data-testid={`member-suspend-${member.id}`}
                  >
                    {member.status === "active" ? "정지" : "활성화"}
                  </button>
                </span>
              </div>
            ))}
            {members.length === 0 && <p className="muted small">회원이 없습니다. /login 에서 가입하면 여기에 표시됩니다.</p>}
          </div>
        </section>
      )}

      {tab === "pg" && data && (
        <section className="card stack" data-testid="admin-pg">
          <h2 style={{ margin: 0 }}>PG 연결</h2>
          <div className={`notice ${data.pg.configured ? "notice-ok" : "notice-warn"} small`} data-testid="pg-status">
            <strong>{data.pg.statusText}</strong>
            <p style={{ margin: "6px 0 0" }}>
              {data.pg.configured
                ? `${data.pg.providerLabel} ${data.pg.modeLabel} · Client ${data.pg.clientKeyMasked} · Secret ${data.pg.hasSecretKey ? "저장됨" : "없음"} · Webhook ${data.pg.hasWebhookSecret ? "저장됨" : "없음"}`
                : "키를 등록하기 전에는 결제창을 열지 않고, 결제 승인을 흉내 내지 않습니다."}
            </p>
          </div>

          {pgNotice && <div className="notice notice-info small" data-testid="pg-notice">{pgNotice}</div>}

          <div className="admin-form">
            <label className="field">
              <span>PG사</span>
              <select value={pgForm.provider} onChange={(event) => setPgForm({ ...pgForm, provider: event.target.value })} data-testid="pg-provider">
                <option value="toss">토스페이먼츠</option>
                <option value="portone">포트원(PortOne)</option>
              </select>
            </label>
            <label className="field">
              <span>모드</span>
              <select value={pgForm.mode} onChange={(event) => setPgForm({ ...pgForm, mode: event.target.value })} data-testid="pg-mode">
                <option value="test">테스트 모드</option>
                <option value="live">실운영 모드</option>
              </select>
            </label>
            <label className="field">
              <span>Client Key {data.pg.clientKeyMasked && <em className="muted small">저장됨 {data.pg.clientKeyMasked}</em>}</span>
              <input
                type="text"
                value={pgForm.clientKey}
                onChange={(event) => setPgForm({ ...pgForm, clientKey: event.target.value })}
                placeholder="새 키를 넣을 때만 입력 (비우면 유지)"
                data-testid="pg-client-key"
              />
            </label>
            <label className="field">
              <span>Secret Key</span>
              <input
                type="password"
                value={pgForm.secretKey}
                onChange={(event) => setPgForm({ ...pgForm, secretKey: event.target.value })}
                placeholder="비우면 기존 값 유지"
                data-testid="pg-secret-key"
              />
            </label>
            <label className="field">
              <span>Webhook Secret</span>
              <input
                type="password"
                value={pgForm.webhookSecret}
                onChange={(event) => setPgForm({ ...pgForm, webhookSecret: event.target.value })}
                placeholder="비우면 기존 값 유지"
                data-testid="pg-webhook-secret"
              />
            </label>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={savePg} disabled={busy} data-testid="pg-save">
              {busy ? "저장 중…" : "PG 설정 저장"}
            </button>
            <span className="small muted">키는 저장 후 마스킹되어 표시되고, 화면·로그에 평문으로 남지 않습니다.</span>
          </div>
          <div className="notice notice-info small">
            <strong>웹훅</strong>
            <p style={{ margin: "6px 0 0" }}>
              주소: <code>/api/payments/webhook</code> · 서명 헤더 <code>x-ndp-signature</code> = HMAC-SHA256(webhook secret, 본문)
            </p>
            <p style={{ margin: "4px 0 0" }}>{data.paymentPolicy.notice}</p>
          </div>
        </section>
      )}

      {tab === "payments" && data && (
        <section className="card stack" data-testid="admin-payments">
          <h2 style={{ margin: 0 }}>결제 내역 ({data.payments.length})</h2>
          <div className="admin-table payments">
            <div className="admin-row head">
              <span>주문</span><span>회원</span><span>상품</span><span>금액</span><span>상태</span><span>일시</span>
            </div>
            {data.payments.map((payment) => (
              <div className="admin-row" key={payment.id} data-testid={`payment-row-${payment.orderId}`}>
                <span className="small">{payment.orderId}</span>
                <span className="small">{memberByOwner.get(payment.ownerKey)?.email ?? "게스트"}</span>
                <span className="small">{payment.itemName}</span>
                <span>{won(payment.amountKrw)}</span>
                <span>
                  <span className={`chip ${payment.status === "paid" ? "chip-approved" : payment.status === "failed" ? "chip-block" : "chip-draft"}`}>
                    {PAYMENT_STATUS_LABEL[payment.status]}
                  </span>
                </span>
                <span className="small muted">{formatDate(payment.paidAt ?? payment.createdAt)}</span>
              </div>
            ))}
            {data.payments.length === 0 && <p className="muted small">결제 내역이 없습니다. PG 미연동 상태에서는 주문이 대기로만 남습니다.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
