"use client";

import { useMemo, useState } from "react";
import { formatDate } from "@/lib/client/api";
import { num, won } from "./format";

export interface Member {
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
  aiSpentKrw: number;
  ownerKey: string;
}

export default function AdminMembers({
  members,
  plans,
  busy,
  onPatch,
}: {
  members: Member[];
  plans: { id: string; name: string }[];
  busy: boolean;
  onPatch: (id: string, patch: Record<string, unknown>) => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return members;
    return members.filter(
      (member) => member.email.toLowerCase().includes(keyword) || member.name.toLowerCase().includes(keyword),
    );
  }, [members, search]);

  return (
    <section className="card stack" data-testid="admin-members">
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>회원 관리 ({num(filtered.length)})</h2>
        <input
          type="search"
          placeholder="이메일·이름 검색"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ maxWidth: 260 }}
          data-testid="admin-member-search"
        />
      </div>
      <div className="admin-table admin-table-scroll">
        <div className="admin-row head">
          <span>회원</span><span>요금제</span><span>크레딧</span><span>프로젝트</span><span>AI 원가</span><span>상태</span><span>관리</span>
        </div>
        {filtered.map((member) => (
          <div className="admin-row" key={member.id} data-testid={`member-row-${member.id}`}>
            <span>
              <strong>{member.name}</strong>
              <em className="small muted">{member.email}</em>
              <em className="small muted">가입 {formatDate(member.createdAt)}</em>
            </span>
            <span>
              <select
                value={member.planId}
                onChange={(event) => onPatch(member.id, { planId: event.target.value })}
                disabled={busy}
                data-testid={`member-plan-${member.id}`}
              >
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.name}</option>
                ))}
              </select>
            </span>
            <span>
              <strong>{member.remaining}건</strong>
              <em className="small muted">월 {member.monthlyLimit} · 보너스 {member.creditBonus}</em>
            </span>
            <span>
              {member.projects}개<em className="small muted">이번 달 {member.projectsThisMonth}</em>
            </span>
            <span className="small">{member.aiSpentKrw > 0 ? won(member.aiSpentKrw) : "-"}</span>
            <span>
              <span className={`chip ${member.status === "active" ? "chip-approved" : "chip-block"}`}>
                {member.status === "active" ? "활성" : "정지"}
              </span>
            </span>
            <span className="admin-actions">
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => onPatch(member.id, { creditDelta: 1 })} data-testid={`member-credit-plus-${member.id}`}>
                +1
              </button>
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => onPatch(member.id, { creditDelta: 10 })} data-testid={`member-credit-plus10-${member.id}`}>
                +10
              </button>
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => onPatch(member.id, { creditDelta: -1 })} data-testid={`member-credit-minus-${member.id}`}>
                −1
              </button>
              <button
                type="button"
                className={`btn btn-small ${member.status === "active" ? "btn-danger" : ""}`}
                disabled={busy}
                onClick={() => onPatch(member.id, { status: member.status === "active" ? "suspended" : "active" })}
                data-testid={`member-suspend-${member.id}`}
              >
                {member.status === "active" ? "정지" : "활성화"}
              </button>
            </span>
          </div>
        ))}
        {filtered.length === 0 && <p className="muted small">회원이 없습니다. /login 에서 가입하면 여기에 표시됩니다.</p>}
      </div>
    </section>
  );
}
