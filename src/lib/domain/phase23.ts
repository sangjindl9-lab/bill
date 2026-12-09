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
  action: "submit" | "approve" | "reject" | "role_change" | "publish" | "rollback" | "payment_refund" | "payment_cancel";
  detail: string | null;
  createdAt: string;
}

/* ────────────────────────────── 3차: 알림·웹훅 ────────────────────────────── */

export const NOTIFICATION_KINDS = ["review_request", "approved", "rejected", "batch_completed", "publish", "billing"] as const;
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

export const PLAN_IDS = ["free", "starter", "pro", "agency"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyProjects: number;
  priceKrw: number;
  /** 월 포함 건수를 다 쓴 뒤 1건을 더 만들 때의 금액. null 이면 업그레이드만 안내한다. */
  overageKrw: number | null;
  trialDays: number | null;
  recommended: boolean;
  features: string[];
}

/** 월 included 건수를 다 쓴 뒤 이어서 만드는 충전 상품 */
export interface CreditPack {
  id: string;
  name: string;
  count: number;
  priceKrw: number;
}

export const CREDIT_PACKS: CreditPack[] = [
  { id: "credit-1", name: "1건 충전", count: 1, priceKrw: 2_500 },
  { id: "credit-10", name: "10건 묶음", count: 10, priceKrw: 19_000 },
];

/** 모든 플랜에 같이 적용되는 크레딧 규칙 — 카피 수정은 무료, AI 이미지·GIF 생성만 차감 */
export const CREDIT_RULES = [
  "카피 수정·텍스트 편집·내 사진 배치는 0크레딧(무료)",
  "AI 착용·연출·디테일 컷과 움직이는 GIF를 새로 만들 때만 1건 = 1크레딧",
  "유료 요금제에서는 크레딧을 다 써도 카피 수정·다시 내보내기는 계속 무료",
];

/** 월 제공 크레딧은 결제 주기에만 쓴다 — 이월하지 않는다(사용자 지시 2026-12-09). */
export const CREDIT_RULE_NO_ROLLOVER = "월 제공 크레딧은 해당 결제 주기에만 사용 (다음 달로 이월되지 않고 매월 리셋)";

export const PLANS: PlanDefinition[] = [
  {
    id: "free",
    name: "무료 체험",
    tagline: "미리보기·편집 1건 체험",
    monthlyProjects: 1,
    priceKrw: 0,
    overageKrw: null,
    trialDays: null,
    recommended: false,
    features: ["AI 상세페이지 1건 미리보기·편집", "카피 수정·텍스트 편집 무료(0크레딧)", "내보내기·다운로드는 유료 요금제에서", "카드 등록 없이 시작"],
  },
  {
    id: "starter",
    name: "스타터",
    tagline: "처음 시작하는 셀러",
    monthlyProjects: 10,
    priceKrw: 19_900,
    overageKrw: 2_500,
    trialDays: null,
    recommended: false,
    features: ["AI 상세페이지 월 10건", "카피 수정·텍스트 편집 무료(0크레딧)", "고화질 JPG·PNG·분할 ZIP", "썸네일·상품정보고시 묶음"],
  },
  {
    id: "pro",
    name: "셀러 프로",
    tagline: "매일 상품을 올리는 셀러",
    monthlyProjects: 30,
    priceKrw: 49_000,
    overageKrw: 2_500,
    trialDays: null,
    recommended: true,
    features: ["AI 상세페이지 월 30건", "스타터의 모든 기능", "일괄 제작(CSV·XLSX)", "다국어(영·일) 번역", "브랜드 키트", "카테고리 맞춤 AI 장면"],
  },
  {
    id: "agency",
    name: "팀·대행",
    tagline: "여러 브랜드를 맡는 팀·대행사",
    monthlyProjects: 100,
    priceKrw: 129_000,
    overageKrw: 2_500,
    trialDays: null,
    recommended: false,
    features: ["AI 상세페이지 월 100건", "프로의 모든 기능", "팀 협업 5인·권한·검수", "웹훅·연동", "우선 처리", "쿠팡·스마트스토어·토스 규격 출력"],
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
