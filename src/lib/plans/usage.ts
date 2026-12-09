/**
 * 월별 사용량(프로젝트 생성 건수)을 프로젝트 목록과 분리해 기록한다.
 *
 * 예전에는 `planOverview` 가 지금 남아 있는 프로젝트만 세었기 때문에,
 * 생성 → 삭제를 반복하면 이번 달 사용 건수가 0으로 되돌아갔다.
 * 이제는 `usage_counters`(owner_key, YYYY-MM, kind)에 누적해 두고,
 * 기존 데이터(이미 만든 프로젝트)는 `Math.max(누적 카운터, 남아 있는 이번 달 프로젝트 수)` 로 보정한다.
 */
import type { Repositories } from "@/lib/repositories";

export const USAGE_KIND_PROJECTS = "projects";

/** UTC 기준 YYYY-MM — 요금제 월 컷과 같은 기준을 쓴다. */
export function usageMonth(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 7);
}

export function monthStartIso(month: string): string {
  return `${month}-01T00:00:00.000Z`;
}

/** 지금 남아 있는 이번 달 프로젝트 수 (샘플 제외) */
export function liveProjectsThisMonth(repos: Repositories, ownerKey: string, now = new Date()): number {
  const start = monthStartIso(usageMonth(now));
  return repos.projects
    .listByOwner(ownerKey)
    .filter((project) => !project.isSample && project.createdAt >= start).length;
}

/**
 * 이번 달 사용 건수.
 * 영속 카운터와 남아 있는 프로젝트 수 중 큰 값 — 삭제해도 줄지 않고, 기존 데이터는 그대로 보존한다.
 */
export function projectsUsedThisMonth(repos: Repositories, ownerKey: string, now = new Date()): number {
  const month = usageMonth(now);
  const stored = repos.usage.get(ownerKey, month, USAGE_KIND_PROJECTS);
  return Math.max(stored, liveProjectsThisMonth(repos, ownerKey, now));
}

/** 프로젝트를 실제로 만들었을 때 호출한다(삭제해도 줄지 않는다). */
export function recordProjectCreated(repos: Repositories, ownerKey: string, now = new Date()): number {
  const month = usageMonth(now);
  const stored = repos.usage.get(ownerKey, month, USAGE_KIND_PROJECTS);
  const live = liveProjectsThisMonth(repos, ownerKey, now);
  // 저장값 + 1 과 남아 있는 프로젝트 수 중 큰 값.
  // - 저장값이 앞서 있으면(이미 지운 프로젝트가 있으면) 계속 1씩 올라간다.
  // - 기존 데이터처럼 카운터가 비어 있어도 이번 달 프로젝트 수로 보정된다.
  return repos.usage.raise(ownerKey, month, USAGE_KIND_PROJECTS, Math.max(stored + 1, live));
}

/** 남은 건수가 요청 건수보다 적은지 (삭제한 프로젝트 때문에 음수가 되지 않게 한다) */
export function remainingAfter(remaining: number, count: number): boolean {
  return remaining >= count;
}
