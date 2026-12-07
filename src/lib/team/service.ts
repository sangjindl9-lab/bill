import { randomUUID } from "node:crypto";
import type { ApprovalLog, TeamMember, TeamRole } from "@/lib/domain/phase23";
import type { Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { badRequest, conflict, notFound } from "@/lib/security/errors";
import { actorLabel, type Actor } from "./permissions";

const OWNER_EMAIL = "owner@local";

/** 소유자(브라우저)를 기본 관리자 멤버로 한 번만 만든다. */
export function ensureOwnerMember(repos: Repositories, ownerKey: string): TeamMember {
  const members = repos.team.list(ownerKey);
  const existing = members.find((member) => member.role === "admin" && member.email === OWNER_EMAIL);
  if (existing) return existing;
  const timestamp = new Date().toISOString();
  const member: TeamMember = {
    id: randomUUID(),
    ownerKey,
    name: "소유자",
    email: OWNER_EMAIL,
    role: "admin",
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  repos.team.insert(member);
  return member;
}

export function listTeam(repos: Repositories, ownerKey: string) {
  ensureOwnerMember(repos, ownerKey);
  return repos.team.list(ownerKey);
}

export function inviteMember(
  repos: Repositories,
  ownerKey: string,
  input: { name: string; email: string; role: TeamRole },
): TeamMember {
  ensureOwnerMember(repos, ownerKey);
  if (repos.team.findByEmail(ownerKey, input.email)) {
    throw conflict("이미 팀에 있는 이메일입니다.");
  }
  const timestamp = new Date().toISOString();
  const member: TeamMember = {
    id: randomUUID(),
    ownerKey,
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    role: input.role,
    status: "invited",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  repos.team.insert(member);
  return member;
}

export function changeMemberRole(
  repos: Repositories,
  ownerKey: string,
  memberId: string,
  role: TeamRole,
  actor: Actor,
): TeamMember {
  const member = repos.team.get(memberId);
  if (!member || member.ownerKey !== ownerKey) throw notFound("팀원을 찾지 못했습니다.");
  if (member.email === OWNER_EMAIL && role !== "admin") {
    throw badRequest("소유자 계정의 관리자 역할은 바꿀 수 없습니다.");
  }
  if (member.role === "admin" && role !== "admin") {
    const admins = repos.team.list(ownerKey).filter((item) => item.role === "admin" && item.status === "active");
    if (admins.length <= 1) throw badRequest("관리자는 최소 1명이어야 합니다.");
  }
  repos.team.update(memberId, { role });
  recordApproval(repos, null, ownerKey, actor, "role_change", `${member.name} 역할 ${member.role} → ${role}`);
  return repos.team.get(memberId)!;
}

export function recordApproval(
  repos: Repositories,
  project: Project | null,
  ownerKey: string,
  actor: Actor,
  action: ApprovalLog["action"],
  detail: string | null,
): ApprovalLog {
  const log: ApprovalLog = {
    id: randomUUID(),
    projectId: project?.id ?? null,
    ownerKey,
    actor: actorLabel(actor),
    role: actor.owner ? "owner" : actor.role,
    action,
    detail,
    createdAt: new Date().toISOString(),
  };
  repos.approvals.insert(log);
  return log;
}

export function addReviewComment(
  repos: Repositories,
  project: Project,
  actor: Actor,
  body: string,
) {
  const comment = {
    id: randomUUID(),
    projectId: project.id,
    author: actorLabel(actor),
    role: (actor.owner ? "owner" : actor.role) as ApprovalLog["role"],
    body: body.trim(),
    createdAt: new Date().toISOString(),
  };
  repos.comments.insert(comment);
  return comment;
}

export function reviewHistory(repos: Repositories, projectId: string) {
  return {
    comments: repos.comments.list(projectId),
    logs: repos.approvals.list(projectId),
  };
}
