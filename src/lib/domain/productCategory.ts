import type { ProductAnalysis } from "@/lib/ai/productAnalysis";

/**
 * 상품 성격별 이미지 장면·섹션 라벨 가이드.
 *
 * 왜 필요한가: 예전에는 사람이 착용/소지하는 상품(wearable)인지 아닌지만 보고
 * 장면을 만들었다. 그래서 타이어가 "주방에서 남성이 양손으로 타이어를 들고 있는"
 * 연출컷으로 나오고, 섹션 배지도 패션 전용인 LOOKBOOK 이 그대로 붙었다.
 *
 * 여기서는 상품 카테고리(패션·자동차용품·전자제품·건강식품·뷰티·생활용품 …)마다
 *   - 그 상품이 실제로 쓰이는 장면(영어 이미지 프롬프트 조각)
 *   - 사람이 등장해야 하는지(personPolicy)
 *   - 섹션 배지·제목
 *   - 카피 작성 시 지켜야 할 사용 장면
 * 을 정하고, Vision 분석이 돌려준 값이 있으면 그 값을 우선하되 검증을 통과한 것만 쓴다.
 */

export const PRODUCT_CATEGORY_IDS = [
  "fashion",
  "automotive",
  "electronics",
  "health",
  "beauty",
  "home",
  "other",
] as const;
export type ProductCategoryId = (typeof PRODUCT_CATEGORY_IDS)[number];

export type PersonPolicy = "required" | "optional" | "none";

export interface CategorySceneGuide {
  /** 메인(히어로) 컷 장면 */
  hero: string;
  /** 두 번째 상황컷 장면 */
  usage: string;
  /** 디테일 클로즈업 대상 */
  detail: string;
  /** 네 번째 추가 컷 장면 (다른 각도·패키지·구성) */
  extra: string;
  /** 절대 하면 안 되는 배치 (프롬프트에 그대로 들어간다) */
  forbidden: string;
}

export interface CategoryProfile {
  id: ProductCategoryId;
  labelKo: string;
  /** 이 성격에 어울리는 기본 템플릿 */
  suggestedTemplate: "fashion" | "living" | "digital";
  personPolicy: PersonPolicy;
  /** 사람이 등장할 때의 영어 묘사 (personPolicy !== "none") */
  person: string;
  labels: {
    galleryKicker: string;
    galleryTitle: string;
    usageTitle: string;
    pointsTitle: string;
  };
  scene: CategorySceneGuide;
  /** 카피 생성에 넣는 한국어 지침 */
  copyGuidance: string;
  /** AI 컷 사진 이름·갤러리 캡션 */
  cutLabels: { hero: string; usage: string; detail: string; extra: string };
}

const FASHION_PERSON =
  "a Korean model in her late twenties with natural makeup and realistic skin texture, wearing an everyday outfit that fits the product";

export const CATEGORY_PROFILES: Record<ProductCategoryId, CategoryProfile> = {
  fashion: {
    id: "fashion",
    labelKo: "패션·잡화",
    suggestedTemplate: "fashion",
    personPolicy: "required",
    person: FASHION_PERSON,
    labels: {
      galleryKicker: "LOOKBOOK",
      galleryTitle: "착용·연출 컷",
      usageTitle: "착용·보관 안내",
      pointsTitle: "소재와 디테일",
    },
    scene: {
      hero: "worn or carried naturally by the model while walking a quiet city street or standing by a bright cafe window, waist-up composition, soft natural daylight",
      usage: "worn or carried in a different everyday setting and pose — seated at a cafe or walking outdoors — clearly showing how it hangs, fits and moves with the body",
      detail: "fabric weave, stitching, edge paint, hardware and label placement of the exact product",
      extra:
        "the product styled flat on a soft neutral fabric surface from directly above, a few everyday accessories beside it for scale, soft window light — a styling flat-lay, no model, different from every previous shot",
      forbidden: "Do not lay the product flat on a table as the main shot and do not let the product cover the model's face.",
    },
    copyGuidance:
      "착용 장면과 코디, 소재감·수납·마감 중심으로 쓴다. 사용법은 착용·보관·관리 순서로 쓴다.",
    cutLabels: { hero: "메인 착용컷", usage: "코디 연출컷", detail: "소재·디테일컷", extra: "스타일링 플랫레이컷" },
  },

  automotive: {
    id: "automotive",
    labelKo: "자동차용품·부품·공구",
    suggestedTemplate: "living",
    personPolicy: "none",
    person: "",
    labels: {
      galleryKicker: "IN USE",
      galleryTitle: "실제 장착 모습",
      usageTitle: "장착·관리 안내",
      pointsTitle: "제품 포인트",
    },
    scene: {
      hero: "the exact product fitted on the wheel of a modern sedan inside a clean service garage — three-quarter view of the wheel arch so the product is clearly visible mounted on the vehicle, polished concrete floor, soft overhead shop lighting, no showroom props",
      usage: "a second view of the same product fitted to the vehicle, the car parked outdoors in soft daylight with its wheel turned slightly toward the camera, different angle from the first photo",
      detail: "tread blocks, shoulder pattern, sidewall lettering, bead edge and rubber texture of the exact product",
      extra:
        "a low-angle shot from close to the garage floor of the exact product fitted on the vehicle, the car body and wheel arch framing it, tread shoulder in sharp focus — a completely different camera height from the other shots",
      forbidden:
        "Never place the product on a table, kitchen counter, dining table, sofa or in a domestic living room. Never show a person standing and holding the product with both hands. The product must not float or be stacked casually indoors — it is shown mounted on the vehicle, the way it is really used.",
    },
    copyGuidance:
      "사용 장면은 차량 장착·주행·계절 교체·정비 현장이다. 사람이 제품을 들어 보이거나 실내(주방·거실)에 놓인 장면은 쓰지 않는다. 사용법은 장착 절차(차량 세우기 → 휠 분리 → 장착 → 공기압 확인 → 위치 교환·보관) 중심으로 쓴다.",
    cutLabels: { hero: "차량 장착컷", usage: "주행·정비 연출컷", detail: "트레드 디테일컷", extra: "로우앵글 장착컷" },
  },

  electronics: {
    id: "electronics",
    labelKo: "전자제품·가전·IT기기",
    suggestedTemplate: "digital",
    personPolicy: "optional",
    person: "a single hand and forearm of a Korean adult, only the hand in frame while operating the product",
    labels: {
      galleryKicker: "IN USE",
      galleryTitle: "실제 사용 환경",
      usageTitle: "설치·사용 방법",
      pointsTitle: "핵심 포인트",
    },
    scene: {
      hero: "installed and working in its real place of use — a tidy modern desk, a living-room media shelf or a kitchen counter — screen or indicator lit, cables neatly arranged, natural indoor light, a few everyday objects for scale but the product clearly the subject",
      usage: "in a different real room of a Korean home, in use — for example on a bedroom nightstand, a home-office desk or a kitchen counter — different angle and setting from the first photo",
      detail: "ports, buttons, seams, coating and finish of the exact product",
      extra:
        "the exact product laid out with its retail box, manual and every included accessory beside it on a clean desk, shot from directly above in soft even light — a what-is-in-the-box composition",
      forbidden:
        "Do not photograph the product in an empty studio void, on a dining table surrounded by unrelated props, or held up in the air for display.",
    },
    copyGuidance:
      "설치 공간과 연결·작동 방식, 규격·호환 중심으로 쓴다. 사용법은 설치 → 연결 → 작동 → 보관 순서로 쓴다. 사람이 제품을 들어 보이는 장면은 쓰지 않는다.",
    cutLabels: { hero: "설치·사용컷", usage: "공간 연출컷", detail: "포트·마감 디테일컷", extra: "구성품·패키지컷" },
  },

  health: {
    id: "health",
    labelKo: "건강기능식품·식품·음료",
    suggestedTemplate: "living",
    personPolicy: "none",
    person: "",
    labels: {
      galleryKicker: "DAILY",
      galleryTitle: "매일 쓰는 모습",
      usageTitle: "섭취·보관 안내",
      pointsTitle: "핵심 포인트",
    },
    scene: {
      hero: "standing upright on a clean bright kitchen table or a bathroom shelf beside a glass of water, soft morning daylight, the package label facing the camera, a light and healthy mood",
      usage: "prepared for daily intake on a tidy kitchen counter — the container open, a tablet or capsule resting on its cap, a glass of water beside it — different angle from the first photo",
      detail: "the tablet or capsule, the label print and the package seal of the exact product",
      extra:
        "the exact product photographed flat from directly above together with its outer carton, a single daily dose in a small dish and a glass of water on a pale linen cloth — a clean what-is-included flat-lay",
      forbidden:
        "Do not show a person swallowing or holding the product to the camera, and do not place it among heavy fried food, alcohol or cluttered props.",
    },
    copyGuidance:
      "섭취 시점(아침·식후·운동 후)과 보관법, 확인된 성분·함량만 쓴다. 효능·치료 표현은 쓰지 않는다. 사용법은 섭취 시점·섭취 방법·보관 순서로 쓴다.",
    cutLabels: { hero: "섭취·준비컷", usage: "일상 연출컷", detail: "제형·패키지 디테일컷", extra: "구성·플랫레이컷" },
  },

  beauty: {
    id: "beauty",
    labelKo: "뷰티·화장품",
    suggestedTemplate: "living",
    personPolicy: "none",
    person: "",
    labels: {
      galleryKicker: "IN USE",
      galleryTitle: "사용 장면",
      usageTitle: "사용 방법",
      pointsTitle: "제형과 디테일",
    },
    scene: {
      hero: "standing on a clean bathroom vanity beside a sink and a folded towel, a few water droplets on the surface, the dispenser ready to use, soft daylight",
      usage: "on a bathroom shelf or powder-room vanity in its real place, the pump pressed and the product ready to dispense — different angle from the first photo",
      detail: "formula texture, nozzle, cap and container finish of the exact product",
      extra:
        "the exact product standing beside its outer box on a clean pale surface, shot from directly above with a small swatch of the formula smeared on the surface nearby — a packaging and texture flat-lay",
      forbidden:
        "Do not show a close-up of a person's face or hands covered in product, and do not place the product on a kitchen table with food.",
    },
    copyGuidance:
      "사용 순서와 제형·사용감, 사용 공간 중심으로 쓴다. 효능·치료 표현은 쓰지 않는다. 사용법은 세안·도포·흡수 순서로 쓴다.",
    cutLabels: { hero: "사용 장면컷", usage: "공간 연출컷", detail: "제형·용기 디테일컷", extra: "패키지·제형 플랫레이컷" },
  },

  home: {
    id: "home",
    labelKo: "생활용품·주방·인테리어",
    suggestedTemplate: "living",
    personPolicy: "optional",
    person: "a single hand and forearm of a Korean adult using the product, only the hand in frame",
    labels: {
      galleryKicker: "IN SPACE",
      galleryTitle: "집에서 쓰는 모습",
      usageTitle: "사용 방법",
      pointsTitle: "이런 점이 좋아요",
    },
    scene: {
      hero: "in the room of a real Korean home where it is actually used — a kitchen counter, a dining table, a bathroom shelf or a living-room side table — styled with a few everyday objects, warm natural daylight, the product clearly the subject",
      usage: "in a different room of the home, in its real place of use, different angle from the first photo",
      detail: "material, seam, coating and finish of the exact product",
      extra:
        "the exact product photographed from directly above on a clean neutral surface together with the parts or accessories it comes with, soft even daylight — a top-down what-is-included shot",
      forbidden: "Do not place the product on an empty studio backdrop or outdoors in a place where it would never be used.",
    },
    copyGuidance:
      "집 안 어디에 두고 어떻게 쓰는지, 관리법 중심으로 쓴다. 사용법은 준비 → 사용 → 세척·보관 순서로 쓴다.",
    cutLabels: { hero: "공간 연출컷", usage: "사용 장면컷", detail: "소재·마감 디테일컷", extra: "구성·탑뷰컷" },
  },

  other: {
    id: "other",
    labelKo: "기타 상품",
    suggestedTemplate: "living",
    personPolicy: "optional",
    person: "a single hand and forearm of a Korean adult using the product, only the hand in frame",
    labels: {
      galleryKicker: "GALLERY",
      galleryTitle: "실제 사용 모습",
      usageTitle: "사용 방법",
      pointsTitle: "핵심 포인트",
    },
    scene: {
      hero: "in a natural, real-life setting where this kind of product is actually used, with soft daylight and a few objects that give scale, the product clearly the subject",
      usage: "in a different realistic setting, in use, different angle from the first photo",
      detail: "surface texture, seams and finish of the exact product",
      extra:
        "the exact product shot from directly above on a clean neutral surface with its packaging and the parts it comes with arranged beside it, soft even light",
      forbidden: "Do not place the product in a setting where it would never be used, and do not have a person hold it up for display.",
    },
    copyGuidance: "상품을 실제로 쓰는 공간과 손동작을 구체적으로 쓴다. 사용법은 준비 → 사용 → 보관 순서로 쓴다.",
    cutLabels: { hero: "사용 연출컷", usage: "상황 연출컷", detail: "디테일 클로즈업컷", extra: "구성·탑뷰컷" },
  },
};

interface KeywordRule {
  id: ProductCategoryId;
  words: string[];
}

/** 사진 분석이 카테고리를 못 정했을 때 쓰는 키워드 추론. 위에서부터 먼저 맞는 것을 쓴다. */
const KEYWORD_RULES: KeywordRule[] = [
  {
    id: "automotive",
    words: [
      "타이어",
      "타이야",
      "휠",
      "자동차",
      "차량",
      "승용차",
      "suv",
      "엔진오일",
      "엔진 오일",
      "브레이크",
      "와이퍼",
      "부동액",
      "카매트",
      "자동차용품",
      "공구",
      "렌치",
      "잭",
      "tire",
      "tyre",
      "wheel",
      "automotive",
      "car part",
      "engine oil",
      "brake pad",
    ],
  },
  {
    id: "electronics",
    words: [
      "전자",
      "가전",
      "노트북",
      "태블릿",
      "스마트폰",
      "휴대폰",
      "이어폰",
      "헤드폰",
      "스피커",
      "모니터",
      "키보드",
      "마우스",
      "충전기",
      "케이블",
      "보조배터리",
      "거치대",
      "공기청정기",
      "선풍기",
      "에어프라이어",
      "전기포트",
      "드라이기",
      "카메라",
      "usb",
      "charger",
      "earbuds",
      "headphone",
      "speaker",
      "laptop",
      "monitor",
      "keyboard",
      "camera",
      "gadget",
    ],
  },
  {
    id: "health",
    words: [
      "비타민",
      "영양제",
      "건강기능식품",
      "유산균",
      "프로바이오틱스",
      "오메가",
      "콜라겐",
      "홍삼",
      "루테인",
      "마그네슘",
      "칼슘",
      "단백질",
      "보충제",
      "정제",
      "캡슐",
      "식품",
      "음료",
      "차(tea)",
      "커피",
      "supplement",
      "vitamin",
      "probiotic",
      "protein powder",
      "capsule",
    ],
  },
  {
    id: "beauty",
    words: [
      "화장품",
      "크림",
      "세럼",
      "앰플",
      "토너",
      "로션",
      "클렌징",
      "샴푸",
      "린스",
      "바디워시",
      "마스크팩",
      "파운데이션",
      "립스틱",
      "향수",
      "뷰티",
      "cosmetic",
      "serum",
      "shampoo",
      "lotion",
      "perfume",
    ],
  },
  {
    id: "fashion",
    words: [
      "가방",
      "토트백",
      "백팩",
      "지갑",
      "의류",
      "티셔츠",
      "셔츠",
      "원피스",
      "자켓",
      "재킷",
      "코트",
      "니트",
      "바지",
      "청바지",
      "데님",
      "신발",
      "운동화",
      "스니커즈",
      "구두",
      "슬리퍼",
      "모자",
      "액세서리",
      "시계",
      "목걸이",
      "귀걸이",
      "안경",
      "선글라스",
      "패션",
      "bag",
      "tote",
      "backpack",
      "wallet",
      "shirt",
      "dress",
      "jacket",
      "shoes",
      "sneakers",
      "watch",
      "jewelry",
      "apparel",
    ],
  },
  {
    id: "home",
    words: [
      "주방",
      "텀블러",
      "컵",
      "냄비",
      "프라이팬",
      "수납",
      "정리함",
      "침구",
      "이불",
      "베개",
      "커튼",
      "조명",
      "스탠드",
      "욕실",
      "샤워",
      "청소",
      "세제",
      "생활용품",
      "인테리어",
      "tumbler",
      "mug",
      "pan",
      "storage box",
      "bedding",
      "towel",
      "detergent",
      "home goods",
    ],
  },
];

/** 글자로 상품 성격을 추론한다. 맞는 것이 없으면 null. */
export function inferCategoryId(text: string): ProductCategoryId | null {
  const haystack = text.toLowerCase();
  for (const rule of KEYWORD_RULES) {
    if (rule.words.some((word) => haystack.includes(word.toLowerCase()))) return rule.id;
  }
  return null;
}

/** Vision 이 준 카테고리 키가 유효한지 확인한다. */
export function isCategoryId(value: unknown): value is ProductCategoryId {
  return typeof value === "string" && (PRODUCT_CATEGORY_IDS as readonly string[]).includes(value);
}

export function profileFor(id: ProductCategoryId): CategoryProfile {
  return CATEGORY_PROFILES[id];
}

/**
 * 분석 결과에서 상품 성격을 정한다.
 * 1) Vision 이 준 categoryKey  2) 카테고리·상품명 글자 추론  3) subjectType/wearable 폴백
 */
export function resolveCategoryProfile(analysis: ProductAnalysis): CategoryProfile {
  if (isCategoryId(analysis.categoryKey)) return CATEGORY_PROFILES[analysis.categoryKey];

  const inferred = inferCategoryId(
    [analysis.category, analysis.productType, analysis.productNameKo, analysis.mainProduct].filter(Boolean).join(" "),
  );
  if (inferred) return CATEGORY_PROFILES[inferred];

  if (analysis.wearable) return CATEGORY_PROFILES.fashion;
  if (analysis.subjectType === "digital") return CATEGORY_PROFILES.electronics;
  if (analysis.subjectType === "fashion") return CATEGORY_PROFILES.fashion;
  if (analysis.subjectType === "living") return CATEGORY_PROFILES.home;
  return CATEGORY_PROFILES.other;
}

export interface CategoryPlan {
  categoryId: ProductCategoryId;
  categoryLabel: string;
  suggestedTemplate: "fashion" | "living" | "digital";
  includePerson: boolean;
  person: string;
  galleryKicker: string;
  galleryTitle: string;
  usageTitle: string;
  pointsTitle: string;
  heroScene: string;
  usageScene: string;
  detailScene: string;
  extraScene: string;
  forbidden: string;
  copyGuidance: string;
  cutLabels: { hero: string; usage: string; detail: string; extra: string };
  /** AI 가 준 장면을 그대로 썼는지(검증 통과) — 검증·디버깅용 */
  sceneSource: "ai" | "profile";
}

const HANGUL = /[가-힣]/;
const HAS_LATIN = /[A-Za-z]/;

/** 이미지 프롬프트용 장면: 영어이고, 너무 길지 않고, 한글이 섞이지 않은 것만 인정한다. */
function cleanEnglishScene(value: unknown, max = 360): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < 12 || text.length > max) return null;
  if (HANGUL.test(text)) return null;
  if (!HAS_LATIN.test(text)) return null;
  return text;
}

/** 섹션 제목: 한국어 위주이고 길이 제한 안이면 인정한다. */
function cleanTitle(value: unknown, max = 24): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < 2 || text.length > max) return null;
  if (!HANGUL.test(text)) return null;
  return text;
}

/** 영문 배지: 대문자·숫자·공백·&·- 만 허용한다. */
function cleanKicker(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().toUpperCase();
  if (text.length < 2 || text.length > 20) return null;
  if (!/^[A-Z0-9 &·'-]+$/.test(text)) return null;
  return text;
}

/**
 * Vision 분석 + 카테고리 프로필을 합쳐 실제 생성에 쓰는 계획을 만든다.
 * AI 값은 검증을 통과한 것만 쓰고, 아니면 프로필 기본값으로 되돌린다.
 */
export function buildCategoryPlan(analysis: ProductAnalysis): CategoryPlan {
  const profile = resolveCategoryProfile(analysis);

  const aiHero = cleanEnglishScene(analysis.lifestyleScenePrompt);
  const aiUsage = cleanEnglishScene(analysis.usageScenePrompt);
  const aiDetail = cleanEnglishScene(analysis.detailScenePrompt);
  const sceneSource = aiHero || aiUsage || aiDetail ? "ai" : "profile";

  const includePerson =
    profile.personPolicy === "required"
      ? true
      : profile.personPolicy === "none"
        ? false
        : typeof analysis.includePerson === "boolean"
          ? analysis.includePerson
          : false;

  return {
    categoryId: profile.id,
    categoryLabel: profile.labelKo,
    suggestedTemplate: profile.suggestedTemplate,
    includePerson,
    person: profile.person,
    galleryKicker: cleanKicker(analysis.galleryKicker) ?? profile.labels.galleryKicker,
    galleryTitle: cleanTitle(analysis.galleryTitle) ?? profile.labels.galleryTitle,
    usageTitle: cleanTitle(analysis.usageTitle, 20) ?? profile.labels.usageTitle,
    pointsTitle: profile.labels.pointsTitle,
    heroScene: aiHero ?? profile.scene.hero,
    // AI 장면은 hero 로만 쓰고, 두 번째 컷은 최소한 프로필 장면을 유지해 같은 그림이 반복되지 않게 한다.
    usageScene: aiUsage && aiUsage !== aiHero ? aiUsage : profile.scene.usage,
    detailScene: aiDetail ?? profile.scene.detail,
    extraScene: profile.scene.extra,
    forbidden: profile.scene.forbidden,
    copyGuidance: profile.copyGuidance,
    cutLabels: profile.cutLabels,
    sceneSource,
  };
}

export function cutLabel(kind: "hero" | "usage" | "detail" | "extra", plan: CategoryPlan): string {
  return plan.cutLabels[kind];
}
