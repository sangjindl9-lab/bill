"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { Payment } from "@/lib/domain/payments";
import type { AiOpsLimits } from "@/lib/domain/adminOps";
import type { DashboardView, SystemStatus } from "@/lib/services/adminOpsService";
import AdminDashboard from "@/components/admin/AdminDashboard";
import AdminMembers, { type Member } from "@/components/admin/AdminMembers";
import AdminApiUsage from "@/components/admin/AdminApiUsage";
import AdminRevenue from "@/components/admin/AdminRevenue";
import AdminOps from "@/components/admin/AdminOps";
import AdminPg, { type PgStatusView } from "@/components/admin/AdminPg";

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
  recentProjects: { id: string; title: string; memberEmail: string | null; status: string; createdAt: string }[];
  payments: Payment[];
  plans: { id: string; name: string; monthlyProjects: number; priceKrw: number }[];
  pg: PgStatusView;
  paymentPolicy: { notice: string; refund: string; termsVersion: string };
  dashboard: DashboardView;
  ai: AiOpsLimits;
  aiKeys: { openai: { masked: string; source: string }; gemini: { masked: string; source: string } };
  providerTests: { openai: unknown; gemini: unknown };
  system: SystemStatus;
}

type Tab = "dashboard" | "members" | "api" | "revenue" | "ops" | "pg";

const TABS: { key: Tab; label: string }[] = [
  { key: "dashboard", label: "대시보드" },
  { key: "revenue", label: "매출·결제" },
  { key: "api", label: "API·비용 관리" },
  { key: "members", label: "회원 관리" },
  { key: "ops", label: "운영 설정" },
  { key: "pg", label: "PG 연결" },
];

export default function AdminPage() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");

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

  async function savePg(form: { provider: string; mode: string; clientKey: string; secretKey: string; webhookSecret: string }) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await apiFetch<{ pg: PgStatusView }>("/api/admin/pg", { method: "PUT", body: JSON.stringify(form) });
      setNotice(result.pg.statusText);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PG 설정을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  if (admin === null) {
    return (
      <div className="auth-shell">
        <p className="muted">관리자 화면을 준비하는 중입니다…</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="auth-shell admin-auth" data-testid="admin-login">
        <div className="auth-card">
          <a className="admin-back" href="/" data-testid="admin-back-site">← 사이트로</a>
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">누</span>
            <div>
              <strong>관리자 로그인</strong>
              <p className="small muted">매출·API 사용량·회원·운영 설정은 관리자만 볼 수 있습니다.</p>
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
                onKeyDown={(event) => {
                  if (event.key === "Enter") void login();
                }}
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

  return (
    <div className="admin-page" data-testid="admin-dashboard">
      <header className="admin-topbar" data-testid="admin-header">
        <div className="admin-topbar-inner">
          <a className="admin-topbar-brand" href="/admin">
            <span className="brand-mark" aria-hidden="true">누</span>
            <span className="admin-brand-full">
              누구나 상세 페이지 <b>· Admin</b>
            </span>
            <span className="admin-brand-short">
              <b>Admin</b>
            </span>
          </a>
          <div className="admin-topbar-actions">
            <a className="btn btn-small" href="/" data-testid="admin-goto-site">사이트로 이동</a>
            <a className="btn btn-small admin-hide-sm" href="/api/health" target="_blank" rel="noreferrer">
              헬스 체크
            </a>
            <button type="button" className="btn btn-small" onClick={logout} data-testid="admin-logout">
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <div className="stack admin-shell">
        <div>
          <h1 style={{ margin: 0 }}>관리자 센터</h1>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            매출·결제, AI 사용량과 원가, 회원, 요금제·공지·점검 설정을 한 화면에서 관리합니다.
          </p>
          <p className="small muted" style={{ margin: "6px 0 0" }} data-testid="admin-session-notice">
            이 브라우저에 관리자 세션이 남아 있습니다(마지막 로그인 후 45분 뒤 자동 만료). 공용 PC라면 지금
            <strong> 로그아웃</strong>해 주세요. 공개 사이트 메뉴에는 관리자 항목이 보이지 않습니다.
          </p>
        </div>

      {error && <div className="notice notice-danger" role="alert" data-testid="admin-error">{error}</div>}
      {notice && <div className="notice notice-info small" data-testid="admin-notice">{notice}</div>}

      <div className="admin-tabs" role="tablist" aria-label="관리자 메뉴">
        {TABS.map((item) => (
          <button
            type="button"
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? "is-active" : ""}
            onClick={() => {
              setTab(item.key);
              setNotice(null);
            }}
            data-testid={`admin-tab-${item.key}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "dashboard" && data && (
        <AdminDashboard
          dashboard={data.dashboard}
          stats={data.stats}
          providerOrder={data.ai.providerOrder}
          aiEnabled={data.ai.enabled}
          budgetKrw={data.ai.monthlyBudgetKrw}
        />
      )}

      {tab === "revenue" && <AdminRevenue onChanged={load} />}

      {tab === "api" && <AdminApiUsage onChanged={load} />}

      {tab === "members" && data && (
        <AdminMembers members={data.members} plans={data.plans} busy={busy} onPatch={patchMember} />
      )}

      {tab === "ops" && <AdminOps onChanged={load} />}

      {tab === "pg" && data && <AdminPg pg={data.pg} busy={busy} onSave={savePg} />}
      </div>
    </div>
  );
}
