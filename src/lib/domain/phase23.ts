import { z } from "zod";
import type { AnyBlock, Fact } from "./types";

/* ────────────────────────────── 2차: 일괄 제작 ────────────────────────────── */

export const BATCH_FIELDS = [
  "sku",
  "name",
  "brand",
  "category",
  "model",
  "color",
  "size",
  "spec",
  "material",
  "components",
  "origin",
  "certification",
  "caution",
] as const;
export type BatchField = (typeof BATCH_FIELDS)[number];

export const BATCH_FIELD_LABEL: Record<BatchField, string> = {
  sku: "SKU",
  name: "상품명",
  brand: "브랜드",
  category: "카테고리",
  model: "모델명",
  color: "색상 옵션",
  size: "사이즈 옵션",
  spec: "규격/스펙",
  material: "소재",
  components: "구성품",
  origin: "원산지",
  certification: "인증",
  caution: "주의사항",
};

/** 필수값은 없다고 자동으로 채우지 않는다. 비어 있으면 그 행을 실행하지 않는다. */
export const BATCH_REQUIRED_FIELDS: BatchField[] = ["sku", "name", "category"];

export type BatchRowStatus = "pending" | "running" | "succeeded" | "failed" | "skipped";

export interface BatchRow {
  id: string;
  jobId: string;
  rowIndex: number;
  sku: string;
  name: string;
  status: BatchRowStatus;
  payload: Partial<Record<BatchField, string>>;
  photoRefs: string[];
  projectId: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export type BatchJobStatus = "draft" | "running" | "completed" | "partial";

export interface BatchJob {
  id: string;
  ownerKey: string;
  name: string;
  sourceName: string;
  status: BatchJobStatus;
  mapping: Record<string, BatchField | null>;
  rowsTotal: number;
  rowsDone: number;
  rowsFailed: number;
  createdAt: string;
  updatedAt: string;
}

export interface BatchValidationIssue {
  rowIndex: number;
  sku: string;
  code: "duplicate_sku" | "missing_required" | "missing_photo";
  message: string;
}

/* ────────────────────────────── 2차: 다국어 ────────────────────────────── */

export const LOCALES = ["ko", "en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_LABEL: Record<Locale, string> = { ko: "한국어", en: "English", ja: "日本語" };

export interface UnitConversion {
  id: string;
  /** 원문 표기 (예: 500mL) */
  original: string;
  /** 변환 표기 (예: 500 mL (16.9 fl oz)) */
  converted: string;
  /** 승인 전에는 출력에 반영하지 않는다. */
  approved: boolean;
  blockId: string | null;
}

export interface Localization {
  id: string;
  projectId: string;
  locale: Exclude<Locale, "ko">;
  status: "draft" | "needs_review" | "approved";
  title: string;
  blocks: AnyBlock[];
  facts: Fact[];
  conversions: UnitConversion[];
  provider: string;
  createdAt: string;
  updatedAt: string;
}

export interface NumberLockViolation {
  blockId: string;
  blockType: string;
  missing: string[];
}

/* ────────────────────────────── 3차: 팀·권한 ────────────────────────────── */

export const TEAM_ROLES = ["worker", "reviewer", "admin"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export const TEAM_ROLE_LABEL: Record<TeamRole, string> = {
  worker: "작업자",
  reviewer: "검수자",
  admin: "관리자",
};

export interface TeamMember {
  id: string;
  ownerKey: string;
  name: string;
  email: string;
  role: TeamRole;
  status: "invited" | "active";
  createdAt: string;
  updatedAt: string;
}

export interface ReviewComment {
  id: string;
  projectId: string;
  author: string;
  role: TeamRole | "owner";
  body: string;
  createdAt: string;
}

export interface ApprovalLog {
  id: string;
  projectId: string | null;
  ownerKey: string;
  actor: string;
  role: TeamRole | "owner";
  action: "submit" | "approve" | "reject" | "role_change" | "publish" | "rollback";
  detail: string | null;
  createdAt: string;
}

/* ────────────────────────────── 3차: 알림·웹훅 ────────────────────────────── */

export const NOTIFICATION_KINDS = ["review_request", "approved", "rejected", "batch_completed", "publish"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface Notification {
  id: string;
  ownerKey: string;
  projectId: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export const WEBHOOK_EVENTS = [
  "review.requested",
  "review.approved",
  "review.rejected",
  "batch.completed",
  "publish.completed",
  "publish.rolled_back",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface Webhook {
  id: string;
  ownerKey: string;
  url: string;
  events: WebhookEvent[];
  secret: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  status: "succeeded" | "failed" | "blocked" | "rate_limited";
  statusCode: number | null;
  signature: string | null;
  payload: string;
  error: string | null;
  createdAt: string;
}

/* ────────────────────────────── 3차: 게시 ────────────────────────────── */

export const PUBLISH_CHANNELS = ["naver_smartstore", "coupang"] as const;
export type PublishChannel = (typeof PUBLISH_CHANNELS)[number];
export const PUBLISH_CHANNEL_LABEL: Record<PublishChannel, string> = {
  naver_smartstore: "네이버 스마트스토어",
  coupang: "쿠팡",
};

export interface PublishConnection {
  id: string;
  ownerKey: string;
  channel: PublishChannel;
  status: "disconnected" | "sandbox" | "connected";
  apiKeyMasked: string | null;
  extra: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface PublishHistory {
  id: string;
  projectId: string;
  ownerKey: string;
  channel: PublishChannel;
  mode: "sandbox" | "live";
  status: "published" | "failed" | "rolled_back";
  version: number;
  snapshot: { blocks: AnyBlock[]; facts: Fact[]; title: string };
  message: string | null;
  createdAt: string;
}

/* ────────────────────────────── 3차: 요금제 ────────────────────────────── */

export const PLAN_IDS = ["trial", "starter", "pro"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  monthlyProjects: number;
  priceKrw: number;
  overageKrw: number | null;
  trialDays: number | null;
  features: string[];
}

export const PLANS: PlanDefinition[] = [
  {
    id: "trial",
    name: "무료 체험",
    monthlyProjects: 5,
    priceKrw: 0,
    overageKrw: null,
    trialDays: 14,
    features: ["프로젝트 5건", "2·3차 기능 포함", "자동 초과 결제 없음"],
  },
  {
    id: "starter",
    name: "스타터",
    monthlyProjects: 30,
    priceKrw: 9_900,
    overageKrw: 500,
    trialDays: null,
    features: ["월 30건 포함", "초과분은 건당 500원(사용자 확인 후)", "팀 3명"],
  },
  {
    id: "pro",
    name: "프로",
    monthlyProjects: 200,
    priceKrw: 39_000,
    overageKrw: 300,
    trialDays: null,
    features: ["월 200건 포함", "초과분은 건당 300원(사용자 확인 후)", "웹훅·게시 이력"],
  },
];

/* ────────────────────────────── 요청 스키마 ────────────────────────────── */

export const stagedCutSchema = z.object({
  mode: z.enum(["remove_bg", "studio_solid", "studio_gradient"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  gradientTo: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  paddingPct: z.number().min(0).max(40).optional(),
  shadow: z.boolean().optional(),
  providerId: z.string().max(60).optional(),
  maxCostKrw: z.number().int().min(0).max(100_000).optional(),
  idempotencyKey: z.string().min(6).max(120).optional(),
});

export const teamInviteSchema = z.object({
  name: z.string().min(1).max(60),
  email: z.string().email().max(160),
  role: z.enum(TEAM_ROLES),
});

export const teamRoleSchema = z.object({ role: z.enum(TEAM_ROLES) });

export const reviewCommentSchema = z.object({ body: z.string().min(1).max(1000) });

export const webhookCreateSchema = z.object({
  url: z.string().url().max(400),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(WEBHOOK_EVENTS.length),
});

export const publishConnectionSchema = z.object({
  channel: z.enum(PUBLISH_CHANNELS),
  status: z.enum(["disconnected", "sandbox", "connected"]),
  apiKey: z.string().max(400).optional(),
  extra: z.record(z.string().max(200)).optional(),
});

export const publishSchema = z.object({
  channel: z.enum(PUBLISH_CHANNELS),
  mode: z.enum(["sandbox", "live"]),
  acknowledged: z.literal(true),
});

export const localizationCreateSchema = z.object({ locale: z.enum(["en", "ja"]) });
export const localizationPatchSchema = z.object({
  blocks: z.array(z.unknown()).optional(),
  approve: z.boolean().optional(),
});
