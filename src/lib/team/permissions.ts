import type { NextRequest } from "next/server";
import type { TeamRole } from "@/lib/domain/phase23";
import { parseCookies } from "@/lib/security/session";
import { forbidden } from "@/lib/security/errors";

export const ROLE_COOKIE = "ndp_role";
export const ACTOR_COOKIE = "ndp_actor";

export interface Actor {
  role: TeamRole;
  name: string;
  /** 로그인 계정 없이 소유자(브라우저)가 기본 관리자로 동작하는지 */
  owner: boolean;
}

export type Permission =
  | "edit"
  | "request_review"
  | "approve"
  | "reject"
  | "comment"
  | "manage_team"
  | "manage_settings"
  | "publish"
  | "rollback"
  | "batch_run"
  | "export";

const ALLOWED: Record<TeamRole, Permission[]> = {
  worker: ["edit", "request_review", "batch_run", "export"],
  reviewer: ["edit", "request_review", "approve", "reject", "comment", "publish", "rollback", "export"],
  admin: [
    "edit",
    "request_review",
    "approve",
    "reject",
    "comment",
    "manage_team",
    "manage_settings",
    "publish",
    "rollback",
    "batch_run",
    "export",
  ],
};

export function isTeamRole(value: string | null | undefined): value is TeamRole {
  return value === "worker" || value === "reviewer" || value === "admin";
}

export function can(actor: Actor, permission: Permission): boolean {
  return ALLOWED[actor.role].includes(permission);
}

export function requirePermission(actor: Actor, permission: Permission): void {
  if (can(actor, permission)) return;
  const label: Record<Permission, string> = {
    edit: "편집",
    request_review: "검수 요청",
    approve: "승인",
    reject: "반려",
    comment: "검수 의견 작성",
    manage_team: "팀 관리",
    manage_settings: "설정 관리",
    publish: "게시",
    rollback: "게시 복원",
    batch_run: "일괄 실행",
    export: "출력",
  };
  throw forbidden(`현재 역할(${actor.role === "worker" ? "작업자" : actor.role === "reviewer" ? "검수자" : "관리자"})로는 ${label[permission]}을(를) 할 수 없습니다.`);
}

const DEFAULT_NAME: Record<TeamRole, string> = { worker: "작업자", reviewer: "검수자", admin: "관리자" };

/** 요청의 역할·이름: 헤더(x-ndp-role) → 쿠키(ndp_role) → 기본 관리자(소유자) */
export function readActor(request: NextRequest | Request): Actor {
  const headerRole = request.headers.get("x-ndp-role");
  const cookies = parseCookies(request.headers.get("cookie"));
  const cookieRole = cookies[ROLE_COOKIE];
  const role = isTeamRole(headerRole) ? headerRole : isTeamRole(cookieRole) ? cookieRole : "admin";
  const headerName = request.headers.get("x-ndp-actor");
  const cookieName = cookies[ACTOR_COOKIE];
  const name = (headerName || cookieName || (headerRole || cookieRole ? DEFAULT_NAME[role] : "소유자")).slice(0, 60);
  const owner = !headerRole && !cookieRole;
  return { role, name, owner };
}

export function actorLabel(actor: Actor): string {
  return actor.owner ? `${actor.name}(소유자)` : actor.name;
}
