import type { Repositories } from "@/lib/repositories";

export interface ClaimResult {
  projects: number;
  notifications: number;
}

/**
 * 로그인 전(게스트 소유자 키)에 만든 작업을 회원 계정으로 넘긴다.
 * 넘기지 않으면 로그인 후 크레딧·사용량 카운터가 게스트 작업을 세지 않아
 * "만들었는데 남은 건수가 그대로"가 된다.
 */
export function claimGuestWork(
  repos: Repositories,
  guestOwnerKey: string | null,
  memberOwnerKey: string,
): ClaimResult {
  if (!guestOwnerKey || guestOwnerKey === memberOwnerKey) return { projects: 0, notifications: 0 };
  // 게스트 키가 다른 회원의 소유 키라면(이미 로그인된 브라우저에서 계정을 바꾼 경우 등)
  // 그 회원의 작업을 이 계정으로 넘겨서는 안 된다.
  if (repos.users.findByOwnerKey(guestOwnerKey)) return { projects: 0, notifications: 0 };
  return repos.transaction(() => ({
    projects: repos.projects.reassignOwner(guestOwnerKey, memberOwnerKey),
    notifications: repos.notifications.reassignOwner(guestOwnerKey, memberOwnerKey),
  }));
}
