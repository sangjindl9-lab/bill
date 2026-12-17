import { z } from "zod";

/* ────────────────────────────── 사실(Fact) ────────────────────────────── */

export const FACT_KINDS = [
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
  "description",
  "price",
] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export const FACT_SOURCES = [
  "seller_input", // 판매자 입력
  "original_photo", // 원본 사진
  "ocr", // OCR (후보만)
  "supplier_doc", // 공급사 자료
  "ai_suggestion", // AI 제안 (승인 전에는 사실이 아님)
] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

export const FACT_STATUSES = ["unverified", "conflict", "approved", "rejected"] as const;
export type FactStatus = (typeof FACT_STATUSES)[number];

export const FACT_SOURCE_LABEL: Record<FactSource, string> = {
  seller_input: "판매자 입력",
  original_photo: "원본 사진",
  ocr: "OCR 추출(후보)",
  supplier_doc: "공급사 자료",
  ai_suggestion: "AI 제안(후보)",
};

export const FACT_STATUS_LABEL: Record<FactStatus, string> = {
  unverified: "미확인",
  conflict: "충돌",
  approved: "승인",
  rejected: "사용 안 함",
};

export interface Fact {
  id: string;
  projectId: string;
  kind: FactKind;
  label: string;
  value: string;
  unit: string | null;
  source: FactSource;
  evidence: string | null;
  status: FactStatus;
  previousValue: string | null;
  conflictValue: string | null;
  updatedAt: string;
  createdAt: string;
}

/* ────────────────────────────── 사진 ────────────────────────────── */

export const PHOTO_ROLES = [
  "hero",
  "front",
  "side",
  "back",
  "label",
  "detail",
  "usage",
  "banner",
] as const;
export type PhotoRole = (typeof PHOTO_ROLES)[number];

export const PHOTO_ROLE_LABEL: Record<PhotoRole, string> = {
  hero: "대표컷",
  front: "정면",
  side: "측면",
  back: "뒷면",
  label: "라벨",
  detail: "디테일",
  usage: "사용컷",
  banner: "고정 배너",
};

export type PhotoWarningCode =
  | "low_resolution"
  | "blurry"
  | "similar"
  | "label_unreadable"
  | "no_angle_guidance"
  | "duplicate_cut";

export interface PhotoWarning {
  code: PhotoWarningCode;
  message: string;
}

export interface Photo {
  id: string;
  projectId: string;
  originalName: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  role: PhotoRole;
  roleSource: "suggested" | "user" | "ai";
  warnings: PhotoWarning[];
  orderIndex: number;
  createdAt: string;
  /** AI 가 만든 컷일 때 생성 제공자 (예: openai_gpt-image-2) */
  provider?: string | null;
  /** AI 컷의 원본 상품 사진 */
  sourcePhotoId?: string | null;
  /** AI 컷 종류: hero(착용·사용) | usage(상황 연출) | detail(디테일) | extra(추가 연출) */
  aiCutKind?: string | null;
  /** 사진 지문(퍼셉추얼 해시) — 중복 판정용 */
  phash?: string | null;
}

export const AI_CUT_LABEL: Record<string, string> = {
  hero: "AI 착용·사용컷",
  usage: "AI 상황 연출컷",
  detail: "AI 디테일컷",
  extra: "AI 추가 연출컷",
  gif: "움직이는 GIF",
  thumbnail: "대표 썸네일",
};

export type DerivativeKind =
  | "crop"
  | "zoom"
  | "rotate"
  | "brightness"
  | "background"
  | "staged";

export interface PhotoDerivative {
  id: string;
  projectId: string;
  photoId: string;
  kind: DerivativeKind;
  params: Record<string, number | string>;
  width: number;
  height: number;
  /** 생성 주체(로컬 Sharp · 외부 이미지 어댑터) */
  provider: string;
  /** true 면 원본을 합성한 연출 컷 — 배지·메타데이터로 원본과 구분한다. */
  staged: boolean;
  label: string;
  createdAt: string;
}

/* ────────────────────────────── 블록 ────────────────────────────── */

export const BLOCK_TYPES = [
  "hero", // 1 Hero — 대표 이미지
  "hook", // 2 Pain — 후킹·공감 (고객 고민 자극)
  "problem", // 3 Problem — 문제 정의 (원인 정리)
  "story", // 4 Story — 전후 이야기 (Before→After)
  "gallery", // 5 Solution — 사진·확대 컷
  "usage", // 6 How — 사용법
  "proof", // 7 Proof — 확인 포인트 (사회적 증거)
  "authority", // 8 Authority — 만든 사람의 기준
  "points", // 9 Benefits — 구매 포인트
  "spec", // 옵션·스펙표
  "risk", // 10 Risk — 구매 안심 (배송·교환·문의)
  "compare", // 11 Compare — 비교표
  "filter", // 12 Filter — 대상 필터 (이런 분께)
  "components", // 구성품·주의사항
  "faq", // FAQ·배송/교환
  "cta", // 13 CTA — 마지막 안내
  "banner", // 고정 배너 (이벤트·공지·안내 이미지)
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABEL: Record<BlockType, string> = {
  hero: "대표 이미지",
  hook: "후킹·공감",
  problem: "문제 정의",
  story: "전후 이야기",
  points: "구매 포인트",
  gallery: "사진·확대 컷",
  usage: "사용법",
  spec: "옵션·스펙표",
  proof: "확인 포인트",
  authority: "브랜드 기준",
  risk: "구매 안심",
  compare: "비교표",
  filter: "대상 필터",
  components: "구성품·주의사항",
  faq: "FAQ·배송/교환",
  cta: "마지막 안내",
  banner: "고정 배너",
};

/**
 * 블록 data 스키마는 누락 키를 기본값으로 채운다.
 * (AI·샘플 생성에서 값이 undefined 로 저장되면 이후 수동 편집 저장이 400 으로 막히던 문제 방지)
 */
const heroDataSchema = z.object({
  heading: z.string().max(160).default(""),
  subheading: z.string().max(400).default(""),
  imagePhotoId: z.string().nullable().default(null),
  badge: z.string().max(40).default(""),
});

const hookDataSchema = z.object({
  eyebrow: z.string().max(40).default(""),
  title: z.string().max(120).default(""),
  body: z.string().max(600).default(""),
  bullets: z.array(z.string().max(120)).max(5).default([]),
  /** 상세 설명 (AI가 쓴 본문) */
  detailTitle: z.string().max(60).optional(),
  detailBody: z.string().max(1200).optional(),
});

const pointsDataSchema = z.object({
  title: z.string().max(80).default(""),
  items: z
    .array(
      z.object({
        title: z.string().max(80),
        body: z.string().max(400),
        /** 특장점과 함께 보여 줄 사진 (없으면 글자만) */
        photoId: z.string().nullable().optional(),
        /** 특장점 분류 라벨 (예: MATERIAL) */
        tag: z.string().max(20).optional(),
      }),
    )
    .max(8)
    .default([]),
});

const problemDataSchema = z.object({
  title: z.string().max(80).default(""),
  body: z.string().max(600).default(""),
  /** 원인 01/02/03 — 상황 설명이지 다른 제품 비방이 아니다 */
  causes: z
    .array(z.object({ title: z.string().max(60).default(""), body: z.string().max(300).default("") }))
    .max(4)
    .default([]),
});

const storyDataSchema = z.object({
  title: z.string().max(80).default(""),
  beforeLabel: z.string().max(24).default("BEFORE"),
  beforeBody: z.string().max(400).default(""),
  afterLabel: z.string().max(24).default("AFTER"),
  afterBody: z.string().max(400).default(""),
  /** 두 장면을 잇는 전환 한 줄 */
  turn: z.string().max(200).default(""),
  /** 전후 장면에 곁들일 사진 (선택) */
  photoId: z.string().nullable().default(null),
});

const proofDataSchema = z.object({
  title: z.string().max(80).default(""),
  body: z.string().max(600).default(""),
  /** 사진·사실로 확인되는 점 — 지어낸 후기가 아니다 */
  highlights: z.array(z.string().max(120)).max(5).default([]),
  /** 판매자가 직접 넣는 실제 후기 — AI 는 비워 둔다 */
  quotes: z
    .array(z.object({ quote: z.string().max(200).default(""), author: z.string().max(40).default("") }))
    .max(3)
    .default([]),
});

const authorityDataSchema = z.object({
  title: z.string().max(80).default(""),
  body: z.string().max(600).default(""),
  name: z.string().max(40).default(""),
  role: z.string().max(60).default(""),
  points: z.array(z.string().max(120)).max(5).default([]),
});

const riskDataSchema = z.object({
  title: z.string().max(80).default(""),
  body: z.string().max(400).default(""),
  items: z
    .array(z.object({ title: z.string().max(60).default(""), body: z.string().max(300).default("") }))
    .max(4)
    .default([]),
  note: z.string().max(300).default(""),
});

const compareDataSchema = z.object({
  title: z.string().max(80).default(""),
  beforeLabel: z.string().max(24).default("흔히 겪는 경우"),
  afterLabel: z.string().max(24).default("이 제품"),
  rows: z
    .array(
      z.object({
        point: z.string().max(40).default(""),
        before: z.string().max(160).default(""),
        after: z.string().max(160).default(""),
      }),
    )
    .max(6)
    .default([]),
});

const filterDataSchema = z.object({
  title: z.string().max(80).default(""),
  recommendTitle: z.string().max(40).default("이런 분께 맞아요"),
  recommend: z.array(z.string().max(120)).max(4).default([]),
  cautionTitle: z.string().max(40).default("이런 분은 천천히 보세요"),
  caution: z.array(z.string().max(120)).max(4).default([]),
});

const ctaDataSchema = z.object({
  title: z.string().max(80).default(""),
  body: z.string().max(400).default(""),
  buttonLabel: z.string().max(30).default("장바구니 담기"),
  note: z.string().max(200).default(""),
});

const bannerDataSchema = z.object({
  /** 프로젝트에 복사된 배너 이미지 (photos.role = 'banner') */
  imagePhotoId: z.string().nullable().default(null),
  name: z.string().max(60).default(""),
  linkUrl: z.string().max(500).default(""),
  position: z.enum(["top", "bottom"]).default("bottom"),
  /** 보관함 배너 id — 같은 배너를 두 번 붙이지 않기 위한 표시 */
  bannerId: z.string().max(60).default(""),
});

const galleryDataSchema = z.object({
  title: z.string().max(80).default(""),
  /** 섹션 위 영문 배지 — 상품 성격에 맞게 (LOOKBOOK, IN USE, DAILY …) */
  kicker: z.string().max(24).optional(),
  items: z
    .array(
      z.object({
        photoId: z.string().nullable().default(null),
        caption: z.string().max(200).default(""),
      }),
    )
    .max(8)
    .default([]),
});

const usageDataSchema = z.object({
  title: z.string().max(80).default(""),
  steps: z.array(z.string().max(300)).max(10).default([]),
  /** 사용법 아래에 덧붙이는 스타일링·활용 안내 */
  note: z.string().max(600).optional(),
});

const specDataSchema = z.object({
  title: z.string().max(80).default(""),
  rows: z
    .array(
      z.object({
        label: z.string().max(60).default(""),
        value: z.string().max(200).default(""),
      }),
    )
    .max(40)
    .default([]),
  showOptions: z.boolean().default(true),
});

const componentsDataSchema = z.object({
  title: z.string().max(80).default(""),
  items: z.array(z.string().max(200)).max(20).default([]),
  cautions: z.array(z.string().max(300)).max(20).default([]),
});

const faqDataSchema = z.object({
  title: z.string().max(80).default(""),
  items: z
    .array(z.object({ q: z.string().max(200).default(""), a: z.string().max(600).default("") }))
    .max(15)
    .default([]),
  shipping: z.string().max(600).default(""),
  exchange: z.string().max(600).default(""),
});

export const BLOCK_DATA_SCHEMAS = {
  hero: heroDataSchema,
  hook: hookDataSchema,
  problem: problemDataSchema,
  story: storyDataSchema,
  points: pointsDataSchema,
  gallery: galleryDataSchema,
  usage: usageDataSchema,
  spec: specDataSchema,
  proof: proofDataSchema,
  authority: authorityDataSchema,
  risk: riskDataSchema,
  compare: compareDataSchema,
  filter: filterDataSchema,
  components: componentsDataSchema,
  faq: faqDataSchema,
  cta: ctaDataSchema,
  banner: bannerDataSchema,
} as const;

export type BlockData = {
  hero: z.infer<typeof heroDataSchema>;
  hook: z.infer<typeof hookDataSchema>;
  problem: z.infer<typeof problemDataSchema>;
  story: z.infer<typeof storyDataSchema>;
  points: z.infer<typeof pointsDataSchema>;
  gallery: z.infer<typeof galleryDataSchema>;
  usage: z.infer<typeof usageDataSchema>;
  spec: z.infer<typeof specDataSchema>;
  proof: z.infer<typeof proofDataSchema>;
  authority: z.infer<typeof authorityDataSchema>;
  risk: z.infer<typeof riskDataSchema>;
  compare: z.infer<typeof compareDataSchema>;
  filter: z.infer<typeof filterDataSchema>;
  components: z.infer<typeof componentsDataSchema>;
  faq: z.infer<typeof faqDataSchema>;
  cta: z.infer<typeof ctaDataSchema>;
  banner: z.infer<typeof bannerDataSchema>;
};

export const blockStyleSchema = z.object({
  backgroundColor: z.string().max(20),
  textColor: z.string().max(20),
  accentColor: z.string().max(20),
  fontFamily: z.string().max(60),
  /** 글자 크기 배율 (1 = 기본). 0.7~1.5 */
  fontScale: z.number().min(0.7).max(1.5).optional(),
  paddingY: z.number().min(0).max(160),
  align: z.enum(["left", "center", "right"]),
  /** 대표 이미지 배치 — cover: 화면 폭에 꽉 차게(기본), card: 여백을 둔 카드형 */
  imageLayout: z.enum(["cover", "card"]).optional(),
  /** 사진 모서리 둥글기(px) */
  imageRadius: z.number().min(0).max(48).optional(),
});
export type BlockStyle = z.infer<typeof blockStyleSchema>;

export interface Block<T extends BlockType = BlockType> {
  id: string;
  projectId: string;
  type: T;
  orderIndex: number;
  visible: boolean;
  data: BlockData[T];
  style: BlockStyle;
  factRefs: string[];
  recheck: boolean;
  recheckReason: string | null;
  updatedAt: string;
}

export type AnyBlock = { [K in BlockType]: Block<K> }[BlockType];

/* ────────────────────────────── 프로젝트 ────────────────────────────── */

export const PROJECT_STATUSES = [
  "draft",
  "needs_review",
  "approved",
  "downloaded",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  draft: "초안",
  needs_review: "검수 필요",
  approved: "승인",
  downloaded: "다운로드 완료",
};

export interface Project {
  id: string;
  ownerKey: string;
  title: string;
  status: ProjectStatus;
  templateId: string;
  channelPresetId: string;
  brandKitId: string | null;
  dismissedIssues: string[];
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  downloadedAt: string | null;
  /** AI 사진 분석 결과(JSON) — 없으면 아직 분석 전 */
  aiAnalysis?: string | null;
  /** AI 생성 단계별 진행 상태(JSON) */
  aiGeneration?: string | null;
  /** 레퍼런스 이미지에서 추출한 색상·무드 (없으면 템플릿 색 사용) */
  palette?: PaletteOverride | null;
  /** 샘플 체험으로 만든 프로젝트 — 무료 크레딧(건수)에 세지 않는다 */
  isSample?: boolean;
}

/** 레퍼런스 이미지의 색감을 상세페이지 전체에 적용할 때 쓰는 팔레트 */
export interface PaletteOverride {
  primary: string;
  accent: string;
  background: string;
  text: string;
  mood: string;
  sourceName?: string;
}

export interface Version {
  id: string;
  projectId: string;
  name: string;
  snapshot: ProjectSnapshot;
  createdAt: string;
}

export interface ProjectSnapshot {
  project: Pick<
    Project,
    "title" | "status" | "templateId" | "channelPresetId"
  >;
  facts: Fact[];
  blocks: AnyBlock[];
  photos: Photo[];
}

export interface OutputRecord {
  id: string;
  projectId: string;
  kind:
    | "jpg"
    | "png"
    | "combined"
    | "combined_png"
    | "sections_zip"
    | "split_zip"
    | "html_zip"
    | "project_json"
    | "bundle_zip";
  filename: string;
  path: string;
  bytes: number;
  projectVersion: number;
  templateVersion: string;
  channelPresetId: string;
  channelVersion: string;
  snapshot: ProjectSnapshot;
  createdAt: string;
}

export interface BrandKit {
  id: string;
  ownerKey: string;
  name: string;
  logoAssetId: string | null;
  colors: { primary: string; secondary: string; background: string };
  fontFamily: string;
  tone: string;
  bannedWords: string[];
  commonNotices: string;
  createdAt: string;
  updatedAt: string;
}

/* ────────────────────────────── 검수 ────────────────────────────── */

export type IssueSeverity = "block" | "warn";

export interface ReviewIssue {
  /** 안정적인 식별자 (숨김 처리 키로 사용) */
  key: string;
  severity: IssueSeverity;
  code:
    | "missing_required_fact"
    | "fact_conflict"
    | "unapproved_fact_used"
    | "unapproved_claim"
    | "placeholder_text"
    | "photo_quality"
    | "recheck_needed"
    | "missing_photo"
    | "banned_word"
    | "candidate_fact";
  message: string;
  blockId?: string;
  factId?: string;
  photoId?: string;
  targetTab?: "photos" | "facts" | "edit" | "review" | "export";
}

export interface ReviewResult {
  issues: ReviewIssue[];
  dismissed: string[];
  blockingCount: number;
  warningCount: number;
  canApprove: boolean;
  canSaleExport: boolean;
  canDraftExport: boolean;
}

export interface ChannelLike {
  width: number;
  maxHeight: number | null;
  maxBytes?: number;
}

export interface ProjectBundle {
  project: Project;
  photos: Photo[];
  derivatives: PhotoDerivative[];
  facts: Fact[];
  blocks: AnyBlock[];
  outputs: OutputRecord[];
  versions: Version[];
  brandKit: BrandKit | null;
  review: ReviewResult;
  template: { id: string; name: string; version: string };
  channel: {
    id: string;
    name: string;
    width: number;
    maxHeight: number | null;
    maxBytes: number;
    sourceUrl: string;
    checkedAt: string;
    notes: string[];
    verified: { width: boolean; maxHeight: boolean; maxBytes: boolean };
  };
}

export const projectCreateSchema = z.object({
  title: z.string().min(1).max(120),
  templateId: z.enum(["living", "fashion", "digital"]),
  channelPresetId: z.enum(["naver_smartstore", "naver_smartstore_860", "coupang", "toss_shopping", "own_mall", "custom"]),
});

export const factInputSchema = z.object({
  kind: z.enum(FACT_KINDS),
  label: z.string().min(1).max(60),
  value: z.string().min(1).max(400),
  unit: z.string().max(20).nullable().optional(),
  source: z.enum(FACT_SOURCES),
  evidence: z.string().max(300).nullable().optional(),
});

export const factUpdateSchema = z.object({
  value: z.string().min(1).max(400),
  unit: z.string().max(20).nullable().optional(),
  source: z.enum(FACT_SOURCES).optional(),
  evidence: z.string().max(300).nullable().optional(),
  approve: z.boolean().optional(),
  /** 후보를 "사용 안 함" 으로 내린다 */
  reject: z.boolean().optional(),
});

export const blockPatchSchema = z.object({
  data: z.unknown().optional(),
  style: blockStyleSchema.partial().optional(),
  visible: z.boolean().optional(),
  orderIndex: z.number().int().min(0).max(200).optional(),
});

export const aiDraftRequestSchema = z.object({
  confirmed: z.literal(true),
  idempotencyKey: z.string().min(6).max(120),
  scope: z.object({
    photoIds: z.array(z.string()).max(2),
    includeFactCandidates: z.boolean(),
  }),
  maxCostKrw: z.number().int().min(0).max(1_000_000),
});

export const aiBlockEditRequestSchema = z.object({
  blockId: z.string().min(1),
  instruction: z.string().min(1).max(300),
  idempotencyKey: z.string().min(6).max(120),
  maxCostKrw: z.number().int().min(0).max(100_000),
});
