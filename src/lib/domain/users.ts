/**
 * 회원 계정. 비로그인(게스트) 흐름은 그대로 두고,
 * 로그인하면 그 회원의 owner_key 로 프로젝트가 묶여 관리자 화면에서 회원별로 보인다.
 */

export type UserStatus = "active" | "suspended";

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  ownerKey: string;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  ownerKey: string;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    ownerKey: user.ownerKey,
    status: user.status,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  active: "활성",
  suspended: "정지",
};
