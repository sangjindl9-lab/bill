"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { OpsSettings, PlanPolicy } from "@/lib/domain/adminOps";
import type { PlanDefinition } from "@/lib/domain/phase23";
import type { SystemStatus } from "@/lib/services/adminOpsService";
import { formatBytes } from "@/lib/client/api";
import { num, won } from "./format";

interface Payload {
  ops: OpsSettings;
  plans: PlanDefinition[];
  system: SystemStatus;
  admin: { id: string; customPassword: boolean };
}

function duration(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${minutes}분`;
  return `${minutes}분`;
}

export default function AdminOps({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [plans, setPlans] = useState<PlanPolicy | null>(null);
  const [form, setForm] = useState({
    signupBonusProjects: 0,
    creditRollover: true,
    noticeEnabled: false,
    noticeText: "",
    noticeLink: "",
    noticeLevel: "info" as "info" | "warn",
    maintenanceEnabled: false,
    maintenanceMessage: "",
  });
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const next = await apiFetch<Payload>("/api/admin/ops");
    setData(next);
    setPlans(next.ops.plans);
    setForm({
      signupBonusProjects: next.ops.signupBonusProjects,
      creditRollover: next.ops.creditRollover,
      noticeEnabled: next.ops.notice.enabled,
      noticeText: next.ops.notice.text,
      noticeLink: next.ops.notice.link,
      noticeLevel: next.ops.notice.level,
      maintenanceEnabled: next.ops.maintenance.enabled,
      maintenanceMessage: next.ops.maintenance.message,
    });
  }, []);

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function save(patch: Record<string, unknown>, message?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<{ message: string }>("/api/admin/ops", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setNotice(message ?? result.message);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "설정을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function setPlanRow(id: keyof PlanPolicy, patch: Partial<PlanPolicy[keyof PlanPolicy]>) {
    setPlans((current) => (current ? { ...current, [id]: { ...current[id], ...patch } } : current));
  }

  if (!data || !plans) {
    return (
      <section className="card stack" data-testid="admin-ops">
        <p className="muted">{error ?? "운영 설정을 불러오는 중입니다…"}</p>
      </section>
    );
  }

  return (
    <div className="stack" data-testid="admin-ops">
      {error && <div className="notice notice-danger" role="alert">{error}</div>}
      {notice && <div className="notice notice-info small" data-testid="ops-notice">{notice}</div>}

      <section className="card stack">
        <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={{ margin: 0 }}>요금제 · 크레딧 정책</h2>
            <p className="muted small" style={{ margin: "4px 0 0" }}>
              여기서 바꾼 가격·포함 건수는 랜딩 첫 화면, /plans, 결제 주문에 바로 반영됩니다.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={busy}
            onClick={() => save({ plans })}
            data-testid="ops-plans-save"
          >
            {busy ? "저장 중…" : "요금제 저장"}
          </button>
        </div>

        <div className="admin-table admin-table-scroll">
          <div className="admin-row admin-row-plans head">
            <span>요금제</span><span>월 요금(원)</span><span>월 포함 건수</span><span>건당 단가</span><span>표시 이름</span>
          </div>
          {(["free", "starter", "pro", "agency"] as const).map((id) => {
            const row = plans[id];
            const base = data.plans.find((plan) => plan.id === id);
            const unit = row.monthlyProjects > 0 && row.priceKrw > 0 ? Math.round(row.priceKrw / row.monthlyProjects) : null;
            return (
              <div className="admin-row admin-row-plans" key={id} data-testid={`ops-plan-${id}`}>
                <span>
                  <strong>{base?.name ?? id}</strong>
                  <em className="small muted">{id}</em>
                </span>
                <span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={row.priceKrw}
                    onChange={(event) => setPlanRow(id, { priceKrw: Number(event.target.value) })}
                    disabled={id === "free"}
                    aria-label={`${base?.name ?? id} 월 요금`}
                    data-testid={`ops-plan-price-${id}`}
                  />
                </span>
                <span>
                  <input
                    type="number"
                    min={0}
                    value={row.monthlyProjects}
                    onChange={(event) => setPlanRow(id, { monthlyProjects: Number(event.target.value) })}
                    aria-label={`${base?.name ?? id} 월 포함 건수`}
                    data-testid={`ops-plan-limit-${id}`}
                  />
                </span>
                <span className="small">{unit ? won(unit) : "-"}</span>
                <span>
                  <input
                    type="text"
                    value={row.name ?? ""}
                    placeholder={base?.name ?? ""}
                    onChange={(event) => setPlanRow(id, { name: event.target.value })}
                    aria-label={`${base?.name ?? id} 표시 이름`}
                  />
                </span>
              </div>
            );
          })}
        </div>

        <div className="admin-form">
          <label className="field">
            <span>신규 가입 무료 체험 크레딧(건)</span>
            <input
              type="number"
              min={0}
              value={form.signupBonusProjects}
              onChange={(event) => setForm({ ...form, signupBonusProjects: Number(event.target.value) })}
              data-testid="ops-signup-bonus"
            />
            <em className="muted small">가입 즉시 지급되는 추가 생성 크레딧</em>
          </label>
          <label className="field">
            <span>크레딧 이월</span>
            <select
              value={form.creditRollover ? "on" : "off"}
              onChange={(event) => setForm({ ...form, creditRollover: event.target.value === "on" })}
              data-testid="ops-rollover"
            >
              <option value="on">이월함 (요금제 안내에 표시)</option>
              <option value="off">이월 안 함</option>
            </select>
          </label>
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() => save({ signupBonusProjects: form.signupBonusProjects, creditRollover: form.creditRollover })}
            data-testid="ops-credit-save"
          >
            크레딧 정책 저장
          </button>
        </div>
      </section>

      <div className="admin-chart-grid">
        <section className="card stack">
          <h2 style={{ margin: 0 }}>공지 배너</h2>
          <p className="muted small" style={{ margin: 0 }}>
            켜면 모든 방문자 화면 상단에 문구가 보입니다. 관리자 화면에도 보이지만 결제·생성 동작은 막지 않습니다.
          </p>
          <label className="field">
            <span>표시</span>
            <select
              value={form.noticeEnabled ? "on" : "off"}
              onChange={(event) => setForm({ ...form, noticeEnabled: event.target.value === "on" })}
              data-testid="ops-notice-enabled"
            >
              <option value="off">숨김</option>
              <option value="on">표시</option>
            </select>
          </label>
          <label className="field">
            <span>문구</span>
            <input
              type="text"
              value={form.noticeText}
              maxLength={300}
              onChange={(event) => setForm({ ...form, noticeText: event.target.value })}
              placeholder="예: 12월 한정 스타터 첫 달 50% 할인"
              data-testid="ops-notice-text"
            />
          </label>
          <label className="field">
            <span>링크(선택)</span>
            <input
              type="text"
              value={form.noticeLink}
              maxLength={500}
              onChange={(event) => setForm({ ...form, noticeLink: event.target.value })}
              placeholder="/plans"
            />
          </label>
          <label className="field">
            <span>색상</span>
            <select
              value={form.noticeLevel}
              onChange={(event) => setForm({ ...form, noticeLevel: event.target.value as "info" | "warn" })}
            >
              <option value="info">기본(차분한 초록)</option>
              <option value="warn">강조(주황)</option>
            </select>
          </label>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() =>
                save({
                  notice: {
                    enabled: form.noticeEnabled,
                    text: form.noticeText,
                    link: form.noticeLink,
                    level: form.noticeLevel,
                  },
                })
              }
              data-testid="ops-notice-save"
            >
              공지 저장
            </button>
          </div>
        </section>

        <section className="card stack">
          <h2 style={{ margin: 0 }}>서비스 점검 모드</h2>
          <p className="muted small" style={{ margin: 0 }}>
            켜면 관리자(/admin)를 뺀 모든 화면에 점검 안내가 표시됩니다. 작업이 끝나면 반드시 꺼 주세요.
          </p>
          <label className="field">
            <span>점검 모드</span>
            <select
              value={form.maintenanceEnabled ? "on" : "off"}
              onChange={(event) => setForm({ ...form, maintenanceEnabled: event.target.value === "on" })}
              data-testid="ops-maintenance-enabled"
            >
              <option value="off">정상 운영</option>
              <option value="on">점검 중 안내 표시</option>
            </select>
          </label>
          <label className="field">
            <span>안내 문구</span>
            <textarea
              rows={4}
              value={form.maintenanceMessage}
              maxLength={500}
              onChange={(event) => setForm({ ...form, maintenanceMessage: event.target.value })}
              data-testid="ops-maintenance-message"
            />
          </label>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className={`btn btn-small ${form.maintenanceEnabled ? "btn-danger" : ""}`}
              disabled={busy}
              onClick={() =>
                save({ maintenance: { enabled: form.maintenanceEnabled, message: form.maintenanceMessage } })
              }
              data-testid="ops-maintenance-save"
            >
              점검 설정 저장
            </button>
          </div>
        </section>
      </div>

      <div className="admin-chart-grid">
        <section className="card stack">
          <h2 style={{ margin: 0 }}>관리자 비밀번호</h2>
          <p className="muted small" style={{ margin: 0 }}>
            관리자 ID는 <code>{data.admin.id}</code> 입니다. ID는 환경변수(ADMIN_ID)로만 바꿀 수 있습니다.
            {data.admin.customPassword ? " 지금은 화면에서 바꾼 비밀번호를 쓰고 있습니다." : " 지금은 환경변수(ADMIN_PW) 비밀번호를 쓰고 있습니다."}
          </p>
          <div className="admin-form">
            <label className="field">
              <span>현재 비밀번호</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password.currentPassword}
                onChange={(event) => setPassword({ ...password, currentPassword: event.target.value })}
                data-testid="ops-pw-current"
              />
            </label>
            <label className="field">
              <span>새 비밀번호 (8자 이상)</span>
              <input
                type="password"
                autoComplete="new-password"
                value={password.newPassword}
                onChange={(event) => setPassword({ ...password, newPassword: event.target.value })}
                data-testid="ops-pw-new"
              />
            </label>
          </div>
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => save({ adminPassword: { reset: true } })}
              data-testid="ops-pw-reset"
            >
              환경변수 값으로 되돌리기
            </button>
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={busy || password.newPassword.length < 8}
              onClick={async () => {
                await save({ adminPassword: password });
                setPassword({ currentPassword: "", newPassword: "" });
              }}
              data-testid="ops-pw-save"
            >
              비밀번호 변경
            </button>
          </div>
        </section>

        <section className="card stack" data-testid="ops-system">
          <div className="row between">
            <h2 style={{ margin: 0 }}>시스템 상태</h2>
            <a className="small" href="/api/health" target="_blank" rel="noreferrer">
              /api/health 열기
            </a>
          </div>
          <dl className="admin-facts">
            <div><dt>데이터베이스</dt><dd>{formatBytes(data.system.dbBytes)} · WAL {formatBytes(data.system.walBytes)}</dd></div>
            <div><dt>저장 파일</dt><dd>{num(data.system.storageFiles)}개 · {formatBytes(data.system.storageBytes)}</dd></div>
            <div><dt>프로젝트 / 회원</dt><dd>{num(data.system.projects)} / {num(data.system.members)}</dd></div>
            <div><dt>결제 / AI 호출</dt><dd>{num(data.system.payments)} / {num(data.system.aiRuns)}</dd></div>
            <div><dt>서버 가동</dt><dd>{duration(data.system.uptimeSec)}</dd></div>
            <div><dt>Node</dt><dd>{data.system.nodeVersion}</dd></div>
            <div><dt>AI 모드(환경변수)</dt><dd>{data.system.aiMode}</dd></div>
            <div><dt>데이터 경로</dt><dd className="small">{data.system.dataDir}</dd></div>
          </dl>
        </section>
      </div>
    </div>
  );
}
