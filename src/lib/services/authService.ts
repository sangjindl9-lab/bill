import { randomUUID } from "node:crypto";
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { effectivePlans, readAiOps, readOpsSettings, verifyStoredAdminPassword } from "@/lib/services/opsService";
import { type PlanId } from "@/lib/domain/phase23";
import { toPublicUser, type PublicUser, type User } from "@/lib/domain/users";
import { hashPassword, verifyPassword } from "@/lib/auth/tokens";
import type { Repositories } from "@/lib/repositories";
import { badRequest, forbidden, notFound, unauthorized } from "@/lib/security/errors";
import {
  DISPOSABLE_EMAIL_MESSAGE,
  canonicalEmailKey,
  isDisposableEmail,
  isEmailFormatOk,
  normalizeEmail,
} from "@/lib/security/emailGuard";
import { newOwnerKey } from "@/lib/security/session";
import { isTrialConsumed } from "@/lib/security/trial";
import { projectsUsedThisMonth } from "@/lib/plans/usage";
import { clearPlanTerm, currentPlanId } from "@/lib/plans/term";

/**
 * 회원 가입·로그인·관리자 인증과 회원 관리.
 * - 프로젝트 생성은 회원만 할 수 있다(비로그인 생성은 API 가 401 로 막는다).
 * - 관리자 계정은 환경변수(ADMIN_ID/ADMIN_PW)로만 둔다.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export { normalizeEmail };

/** 가입 가능한 이메일인지 — 일회용 메일 도메인과 점·플러스 변형 중복을 거부한다. */
export function assertSignupEmailAllowed(repos: Repositories, email: string): void {
  if (isDisposableEmail(email)) {
    throw badRequest(DISPOSABLE_EMAIL_MESSAGE, "disposable_email");
  }
  const aliasOwner = repos.settings.get(canonicalEmailKey(email));
  if (aliasOwner && !repos.users.get(aliasOwner)) {
    // 남은 설정만 있고 회원이 없으면 잘못된 기록이므로 지우고 진행한다.
    repos.settings.remove(canonicalEmailKey(email));
    return;
  }
  if (aliasOwner) {
    throw badRequest(DISPOSABLE_EMAIL_MESSAGE, "email_alias_taken");
  }
}

/** Google 계정의 이메일도 점(·)·플러스(+)·googlemail.com 정규화로 중복 계정을 막는다. */
function assertGoogleAliasAllowed(repos: Repositories, email: string): void {
  const aliasOwner = repos.settings.get(canonicalEmailKey(email));
  if (!aliasOwner) return;
  const aliasUser = repos.users.get(aliasOwner);
  if (!aliasUser) {
    // 남은 설정만 있고 회원이 없으면 잘못된 기록으로 보고 지운다.
    repos.settings.remove(canonicalEmailKey(email));
    return;
  }
  if (aliasUser.email === email) return;
  throw badRequest(
    `이미 ${aliasUser.email} 계정으로 가입되어 있습니다. 점·플러스로 변형한 같은 메일함은 새 계정을 만들 수 없습니다. 같은 메일함의 원래 주소로 로그인해 주세요.`,
    "google_email_variant",
  );
}

export function signup(
  repos: Repositories,
  input: { email: string; name: string; password: string },
): User {
  const email = normalizeEmail(input.email);
  if (!EMAIL.test(email) || !isEmailFormatOk(email)) throw badRequest("이메일 형식을 확인해 주세요.");
  if (input.password.length < 8) throw badRequest("비밀번호는 8자 이상으로 정해 주세요.");
  if (repos.users.findByEmail(email)) throw badRequest("이미 가입된 이메일입니다.", "email_taken");
  assertSignupEmailAllowed(repos, email);

  const now = new Date().toISOString();
  const user: User = {
    id: randomUUID(),
    email,
    name: input.name.trim().slice(0, 40) || email.split("@")[0],
    passwordHash: hashPassword(input.password),
    ownerKey: newOwnerKey(),
    status: "active",
    createdAt: now,
    lastLoginAt: now,
  };
  repos.users.create(user);
  repos.settings.set(`plan:${user.ownerKey}`, "free");
  // 같은 메일함(점·플러스 변형)의 중복 가입을 막기 위한 표식
  repos.settings.set(canonicalEmailKey(email), user.id);
  // 신규 가입 무료 체험 크레딧(관리자 운영 설정)
  const { signupBonusProjects } = readOpsSettings(repos);
  if (signupBonusProjects > 0) {
    repos.settings.set(`credit-bonus:${user.ownerKey}`, String(signupBonusProjects));
  }
  return user;
}

export function login(repos: Repositories, input: { email: string; password: string }): User {
  const user = repos.users.findByEmail(normalizeEmail(input.email));
  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    throw unauthorized("이메일 또는 비밀번호가 맞지 않습니다.");
  }
  if (user.status === "suspended") {
    throw forbidden("정지된 계정입니다. 운영자에게 문의해 주세요.");
  }
  repos.users.update(user.id, { lastLoginAt: new Date().toISOString() });
  return { ...user, lastLoginAt: new Date().toISOString() };
}

/**
 * Google 로그인 — 이메일이 같은 회원이 있으면 그 계정으로 로그인하고,
 * 없으면 새 회원을 만든다(비밀번호는 임의값을 넣어 비밀번호 로그인으로는 열리지 않게 한다).
 */
export function loginWithGoogle(
  repos: Repositories,
  profile: { email: string; name?: string },
): { user: User; created: boolean } {
  const email = normalizeEmail(profile.email);
  if (!EMAIL.test(email) || !isEmailFormatOk(email)) throw badRequest("Google 계정의 이메일을 확인하지 못했습니다.");
  if (isDisposableEmail(email)) {
    throw forbidden(DISPOSABLE_EMAIL_MESSAGE);
  }
  const now = new Date().toISOString();
  const existing = repos.users.findByEmail(email);
  if (existing) {
    if (existing.status === "suspended") throw forbidden("정지된 계정입니다. 운영자에게 문의해 주세요.");
    // 이메일 가입에는 인증 절차가 없다. 남이 이 주소로 먼저 가입해 둔 계정일 수 있으므로,
    // Google 이 소유를 확인해 준 첫 로그인 때 기존 비밀번호를 무효화한다(이후에는 Google 로 로그인).
    const linkedKey = `google-linked:${existing.id}`;
    if (!repos.settings.get(linkedKey) && repos.settings.get(`signup-provider:${existing.id}`) !== "google") {
      repos.users.update(existing.id, { passwordHash: hashPassword(randomUUID()), lastLoginAt: now });
      repos.settings.set(linkedKey, now);
    } else {
      repos.users.update(existing.id, { lastLoginAt: now });
    }
    return { user: { ...existing, lastLoginAt: now }, created: false };
  }

  const user: User = {
    id: randomUUID(),
    email,
    name: (profile.name ?? "").trim().slice(0, 40) || email.split("@")[0],
    passwordHash: hashPassword(randomUUID()),
    ownerKey: newOwnerKey(),
    status: "active",
    createdAt: now,
    lastLoginAt: now,
  };
  // 이메일 가입과 같은 기준으로 점(·)·플러스(+)·googlemail.com 변형을 본다.
  // 같은 메일함으로 새 계정을 또 만들면 무료 체험을 두 번 받으므로, 기존 계정 주소로 로그인하게 한다.
  assertGoogleAliasAllowed(repos, email);
  repos.users.create(user);
  repos.settings.set(canonicalEmailKey(email), user.id);
  repos.settings.set(`plan:${user.ownerKey}`, "free");
  repos.settings.set(`signup-provider:${user.id}`, "google");
  const { signupBonusProjects } = readOpsSettings(repos);
  if (signupBonusProjects > 0) {
    repos.settings.set(`credit-bonus:${user.ownerKey}`, String(signupBonusProjects));
  }
  return { user, created: true };
}

export function publicUser(user: User): PublicUser {
  return toPublicUser(user);
}

/* ─────────────────────────── 관리자 ─────────────────────────── */

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyAdminCredentials(id: string, password: string, repos?: Repositories): boolean {
  const expectedId = config.adminId.trim();
  if (!expectedId) return false;
  if (!safeEqual(id.trim(), expectedId)) return false;
  // 관리자 화면에서 바꿔 저장한 비밀번호가 있으면 그 값으로 확인한다.
  if (repos) {
    const stored = verifyStoredAdminPassword(repos, password);
    if (stored !== null) return stored;
  }
  // 환경변수 비밀번호가 없으면 기본 비밀번호를 추측할 수 없도록 무조건 막는다.
  if (!config.adminPw) return false;
  return safeEqual(password, config.adminPw);
}

/** 관리자 세션 토큰 — 회원 토큰과 섞이지 않도록 접두사를 붙인다. */
export function adminSubject(): string {
  return `admin:${config.adminId}`;
}

/* ─────────────────────────── 회원 관리 ─────────────────────────── */

export interface MemberRow {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  planId: PlanId;
  planName: string;
  projects: number;
  projectsThisMonth: number;
  monthlyLimit: number;
  creditBonus: number;
  remaining: number;
  aiSpentKrw: number;
  ownerKey: string;
}

function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

function userAiSpend(repos: Repositories, ownerKey: string, monthPrefix: string): number {
  return repos.aiRuns.sumByOwnerSince(ownerKey, `${monthPrefix}-01`);
}

export function readCreditBonus(repos: Repositories, ownerKey: string): number {
  const raw = repos.settings.get(`credit-bonus:${ownerKey}`);
  const value = Number(raw ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function memberRows(repos: Repositories, now = new Date()): MemberRow[] {
  const start = monthStart(now);
  const month = start.slice(0, 7);
  const plans = effectivePlans(repos);
  return repos.users.list().map((user) => {
    // 결제 이용 기간이 지난 요금제는 무료로 되돌린 값을 읽는다.
    const stored = currentPlanId(repos, user.ownerKey, now);
    const plan = plans.find((item) => item.id === stored) ?? plans[0];
    const projects = repos.projects.listByOwner(user.ownerKey);
    // 이번 달 사용 건수는 지워도 줄지 않는 누적 카운터로 센다(요금제 화면과 같은 기준).
    const projectsThisMonth = projectsUsedThisMonth(repos, user.ownerKey, now);
    const creditBonus = readCreditBonus(repos, user.ownerKey);
    // 같은 기기·IP·계정에서 무료 체험을 마친 계정은 무료 1건을 주지 않는다(운영자 화면에도 그대로 보인다).
    const trialConsumed = plan.id === "free" && isTrialConsumed(repos, user.ownerKey);
    const monthlyFree = trialConsumed ? 0 : plan.monthlyProjects;
    const remaining = Math.max(0, monthlyFree - projectsThisMonth + creditBonus);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      status: user.status,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      planId: plan.id,
      planName: plan.name,
      projects: projects.length,
      projectsThisMonth,
      monthlyLimit: monthlyFree,
      creditBonus,
      remaining,
      aiSpentKrw: userAiSpend(repos, user.ownerKey, month),
      ownerKey: user.ownerKey,
    };
  });
}

export interface AdminOverview {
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
  members: MemberRow[];
  recentProjects: {
    id: string;
    title: string;
    ownerKey: string;
    memberName: string | null;
    memberEmail: string | null;
    status: string;
    createdAt: string;
  }[];
}

export function adminOverview(repos: Repositories, now = new Date()): AdminOverview {
  const start = monthStart(now);
  const month = start.slice(0, 7);
  const users = repos.users.list();
  const byOwner = new Map(users.map((user) => [user.ownerKey, user]));
  const all = users.flatMap((user) => repos.projects.listByOwner(user.ownerKey));
  const thisMonth = all.filter((project) => project.createdAt >= start);

  const aiCostKrw = repos.budget.sumForMonth(month);
  const budget = readAiOps(repos).monthlyBudgetKrw;

  let aiImagesThisMonth = 0;
  for (const project of thisMonth) {
    aiImagesThisMonth += repos.photos.list(project.id).filter((photo) => photo.roleSource === "ai").length;
  }

  const recentProjects = [...all]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 12)
    .map((project) => {
      const user = byOwner.get(project.ownerKey) ?? null;
      return {
        id: project.id,
        title: project.title,
        ownerKey: project.ownerKey,
        memberName: user?.name ?? null,
        memberEmail: user?.email ?? null,
        status: project.status,
        createdAt: project.createdAt,
      };
    });

  const payments = repos.payments.listAll();
  const revenueKrw = payments.filter((payment) => payment.status === "paid").reduce((sum, payment) => sum + payment.amountKrw, 0);

  return {
    stats: {
      users: users.length,
      activeUsers: users.filter((user) => user.status === "active").length,
      suspendedUsers: users.filter((user) => user.status === "suspended").length,
      projects: all.length,
      projectsThisMonth: thisMonth.length,
      aiImagesThisMonth,
      aiCostKrw,
      monthlyBudgetKrw: budget,
      budgetPercent: budget > 0 ? Math.min(100, Math.round((aiCostKrw / budget) * 100)) : 0,
      revenueKrw,
      payments: payments.length,
    },
    members: memberRows(repos, now),
    recentProjects,
  };
}

export interface MemberPatch {
  planId?: string;
  creditDelta?: number;
  status?: "active" | "suspended";
}

export function updateMember(repos: Repositories, memberId: string, patch: MemberPatch): MemberRow {
  const user = repos.users.get(memberId);
  if (!user) throw notFound("회원을 찾을 수 없습니다.");

  if (patch.planId) {
    const plan = effectivePlans(repos).find((item) => item.id === patch.planId);
    if (!plan) throw badRequest("없는 요금제입니다.");
    repos.settings.set(`plan:${user.ownerKey}`, plan.id);
    // 관리자가 직접 지정한 요금제는 결제 이용 기간과 무관하게, 관리자가 다시 바꿀 때까지 유지한다.
    clearPlanTerm(repos, user.ownerKey);
  }

  if (typeof patch.creditDelta === "number" && patch.creditDelta !== 0) {
    const delta = Math.trunc(patch.creditDelta);
    if (Math.abs(delta) > 1000) throw badRequest("크레딧은 한 번에 1,000건까지 조정할 수 있습니다.");
    const current = readCreditBonus(repos, user.ownerKey);
    repos.settings.set(`credit-bonus:${user.ownerKey}`, String(current + delta));
  }

  if (patch.status) {
    repos.users.update(user.id, { status: patch.status });
    if (patch.status === "suspended") {
      // 기존 브라우저 쿠키로도 접근하지 못하도록 소유자 키를 새로 발급한다.
      repos.users.update(user.id, { ownerKey: newOwnerKey() });
    }
  }

  const row = memberRows(repos).find((member) => member.id === memberId);
  if (!row) throw notFound("회원을 찾을 수 없습니다.");
  return row;
}

export function hmacHex(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}
