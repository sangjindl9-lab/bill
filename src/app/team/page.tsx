"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import { TEAM_ROLE_LABEL, type ApprovalLog, type TeamMember, type TeamRole } from "@/lib/domain/phase23";

interface TeamResponse {
  members: TeamMember[];
  actor: { role: TeamRole; name: string; owner: boolean };
  roles: { id: TeamRole; label: string }[];
  permissions: Record<TeamRole, string[]>;
  note: string;
}

const ACTION_LABEL: Record<string, string> = {
  submit: "검수 요청",
  approve: "승인",
  reject: "반려",
  role_change: "역할 변경",
  publish: "게시",
  rollback: "복원",
};

export default function TeamPage() {
  const [data, setData] = useState<TeamResponse | null>(null);
  const [logs, setLogs] = useState<(ApprovalLog & { projectTitle: string | null })[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("worker");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [team, activity] = await Promise.all([
        apiFetch<TeamResponse>("/api/team"),
        apiFetch<{ logs: (ApprovalLog & { projectTitle: string | null })[] }>("/api/team/activity"),
      ]);
      setData(team);
      setLogs(activity.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "팀 정보를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function invite() {
    setBusy("invite");
    setError(null);
    try {
      const response = await apiFetch<{ members: TeamMember[]; note: string }>("/api/team/invite", {
        method: "POST",
        body: JSON.stringify({ name, email, role }),
      });
      setNotice(response.note);
      setName("");
      setEmail("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "팀원을 추가하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(memberId: string, next: TeamRole) {
    setBusy(`role-${memberId}`);
    setError(null);
    try {
      await apiFetch(`/api/team/${memberId}`, { method: "PATCH", body: JSON.stringify({ role: next }) });
      await load();
      setNotice("역할을 바꿨습니다. 승인 이력에 기록했습니다.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "역할을 바꾸지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function switchRole(next: TeamRole | "owner") {
    setBusy("switch");
    setError(null);
    try {
      if (next === "owner") {
        await apiFetch("/api/team/role", { method: "DELETE" });
      } else {
        await apiFetch("/api/team/role", { method: "POST", body: JSON.stringify({ role: next }) });
      }
      await load();
      setNotice(next === "owner" ? "소유자(관리자) 세션으로 돌아왔습니다." : `${TEAM_ROLE_LABEL[next]} 역할로 전환했습니다.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "역할을 전환하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" data-testid="team-page">
      <div className="page-head">
        <div>
          <h1>팀 · 권한 · 검수 이력</h1>
          <p className="muted">
            작업자는 편집·검수 요청만, 검수자는 승인·반려·의견, 관리자는 팀·설정까지 맡습니다. 승인·반려·역할 변경은 감사 이력에
            남습니다.
          </p>
        </div>
      </div>

      {error && <div className="notice notice-danger" data-testid="team-error">{error}</div>}
      {notice && <div className="notice notice-ok" data-testid="team-notice">{notice}</div>}

      <section className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>현재 세션 역할</h2>
          {data && (
            <span className="chip chip-approved" data-testid="current-role">
              {TEAM_ROLE_LABEL[data.actor.role]}
              {data.actor.owner ? " (소유자)" : ` · ${data.actor.name}`}
            </span>
          )}
        </div>
        <div className="row">
          {(["worker", "reviewer", "admin"] as TeamRole[]).map((item) => (
            <button
              type="button"
              key={item}
              className="btn btn-small"
              disabled={busy !== null}
              onClick={() => void switchRole(item)}
              data-testid={`switch-${item}`}
            >
              {TEAM_ROLE_LABEL[item]}(으)로 전환
            </button>
          ))}
          <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void switchRole("owner")} data-testid="switch-owner">
            소유자로 복귀
          </button>
        </div>
        <p className="small muted">{data?.note}</p>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>권한표</h2>
        <div className="stack">
          {data &&
            (Object.keys(data.permissions) as TeamRole[]).map((item) => (
              <div className="row between" key={item}>
                <strong>{TEAM_ROLE_LABEL[item]}</strong>
                <span className="small muted">{data.permissions[item].join(" · ")}</span>
              </div>
            ))}
        </div>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>팀원</h2>
        <div className="stack" data-testid="team-members">
          {data?.members.map((member) => (
            <div className="output-item" key={member.id}>
              <span>
                <strong>{member.name}</strong> <span className="muted small">{member.email}</span>
                <br />
                <span className="muted small">
                  {member.status === "active" ? "활성" : "초대됨"} · {formatDate(member.createdAt)}
                </span>
              </span>
              <select
                value={member.role}
                disabled={busy !== null || member.email === "owner@local"}
                onChange={(event) => void changeRole(member.id, event.target.value as TeamRole)}
                aria-label={`${member.name} 역할`}
                data-testid={`member-role-${member.email}`}
              >
                {(["worker", "reviewer", "admin"] as TeamRole[]).map((item) => (
                  <option key={item} value={item}>
                    {TEAM_ROLE_LABEL[item]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <h3>팀원 추가 (초대는 명단에만 기록)</h3>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label className="field" style={{ flex: 1 }}>
            <span>이름</span>
            <input value={name} onChange={(event) => setName(event.target.value)} data-testid="invite-name" />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>이메일</span>
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} data-testid="invite-email" />
          </label>
          <label className="field" style={{ width: 120 }}>
            <span>역할</span>
            <select value={role} onChange={(event) => setRole(event.target.value as TeamRole)} data-testid="invite-role">
              {(["worker", "reviewer", "admin"] as TeamRole[]).map((item) => (
                <option key={item} value={item}>
                  {TEAM_ROLE_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-primary" disabled={busy !== null || !name || !email} onClick={() => void invite()} data-testid="invite-submit">
            추가
          </button>
        </div>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>감사 이력</h2>
        {logs.length === 0 && <p className="small muted">아직 기록이 없습니다.</p>}
        <div className="stack" data-testid="team-activity">
          {logs.map((log) => (
            <div className="output-item" key={log.id}>
              <span>
                <strong>{ACTION_LABEL[log.action] ?? log.action}</strong> · {log.actor} ({log.role})
                <br />
                <span className="muted small">
                  {log.projectTitle ? `${log.projectTitle} · ` : ""}
                  {log.detail ?? ""}
                </span>
              </span>
              <span className="muted small">{formatDate(log.createdAt)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
