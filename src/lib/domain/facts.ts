import type { Fact, FactKind } from "./types";

export interface FactDefinition {
  kind: FactKind;
  label: string;
  /** 판매용 출력에 반드시 있어야 하는 값 */
  required: boolean;
  hint: string;
}

/**
 * 상품 원본 카드의 표준 항목.
 * 초안을 만들 때 모든 항목을 강제로 입력시키지 않는다. (필수 여부는 출력 단계에서만 검사)
 */
export const FACT_DEFINITIONS: FactDefinition[] = [
  { kind: "sku", label: "SKU", required: true, hint: "판매자가 쓰는 상품 코드" },
  { kind: "name", label: "상품명", required: true, hint: "쇼핑몰에 노출할 상품명" },
  { kind: "brand", label: "브랜드", required: false, hint: "브랜드명 또는 상호" },
  { kind: "category", label: "카테고리", required: true, hint: "예: 생활용품 > 텀블러" },
  { kind: "model", label: "모델명", required: false, hint: "제조사 모델명" },
  { kind: "color", label: "색상 옵션", required: false, hint: "판매하는 색상" },
  { kind: "size", label: "사이즈 옵션", required: false, hint: "판매하는 사이즈" },
  { kind: "spec", label: "규격/스펙", required: false, hint: "용량·크기 등 확인된 수치" },
  { kind: "material", label: "소재", required: false, hint: "확인된 소재만" },
  { kind: "components", label: "구성품", required: false, hint: "박스에 들어가는 것" },
  { kind: "origin", label: "원산지", required: false, hint: "확인된 원산지" },
  { kind: "certification", label: "인증", required: false, hint: "확인된 인증만" },
  { kind: "caution", label: "주의사항", required: false, hint: "사용 시 주의" },
  { kind: "description", label: "상세 설명", required: false, hint: "판매자가 직접 쓴 상품 설명 (AI가 이 내용을 우선 반영)" },
  { kind: "price", label: "판매가", required: false, hint: "판매자가 입력한 가격" },
];

export function definitionFor(kind: FactKind): FactDefinition | undefined {
  return FACT_DEFINITIONS.find((item) => item.kind === kind);
}

export const REQUIRED_FACT_KINDS: FactKind[] = FACT_DEFINITIONS.filter(
  (item) => item.required,
).map((item) => item.kind);

/* ───────────────────────── 미승인 주장 탐지 ───────────────────────── */

const UNIT_PATTERN =
  "(ml|mL|ML|L|g|kg|cm|mm|m|시간|분|초|W|V|mAh|GB|TB|개|매|장|%|원|년|개월|회|중|겹|단|Watt)";

const NUMBER_UNIT = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${UNIT_PATTERN}`, "g");

const CLAIM_WORDS = [
  "최고",
  "최초",
  "1위",
  "최상급",
  "100%",
  "무료배송",
  "당일배송",
  "즉시배송",
  "반값",
  "파격",
  "항균",
  "살균",
  "무독성",
  "친환경",
  "특허",
  "보증",
  "A/S",
  "AS 보장",
  "인증",
  "KC",
  "효능",
  "치료",
  "재생",
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export interface ClaimScanResult {
  numbers: string[];
  words: string[];
}

/** 본문에서 "근거가 있어야 할 주장"을 뽑는다. */
export function scanClaims(text: string): ClaimScanResult {
  const numbers = Array.from(text.matchAll(NUMBER_UNIT)).map((match) =>
    normalize(match[0]),
  );
  const words = CLAIM_WORDS.filter((word) => text.includes(word));
  return { numbers, words };
}

/**
 * 승인된 사실만으로 설명되지 않는 주장 목록을 돌려준다.
 * - 수치+단위는 승인된 사실 값에 같은 표기가 있어야 통과
 * - 인증·보증·효능 같은 단어는 승인된 '인증' 사실이 있거나 브랜드 공통 안내에 있어야 통과
 */
export function findUnexplainedClaims(
  text: string,
  facts: Pick<Fact, "kind" | "value" | "unit" | "status">[],
  brandNotices = "",
): ClaimScanResult {
  const approved = facts.filter((fact) => fact.status === "approved");
  const approvedText = normalize(
    [...approved.map((fact) => `${fact.value} ${fact.unit ?? ""}`), brandNotices].join(" "),
  );
  const certified = approved.some((fact) => fact.kind === "certification");

  const scan = scanClaims(text);
  const numbers = scan.numbers.filter((token) => {
    const compact = token.replace(/\s+/g, "");
    return !approvedText.replace(/\s+/g, "").includes(compact);
  });
  const words = scan.words.filter((word) => {
    if (word === "인증" || word === "KC") return !certified && !approvedText.includes(word.toLowerCase());
    return !approvedText.includes(word.toLowerCase());
  });
  return { numbers, words };
}

/* ───────────────────────── 미확인/자리표시 문구 ───────────────────────── */

export const PLACEHOLDER_MARKERS = ["확인 필요", "입력해 주세요", "미확인"];

export function findPlaceholders(text: string): string[] {
  return PLACEHOLDER_MARKERS.filter((marker) => text.includes(marker));
}

export function isPlaceholder(text: string): boolean {
  return findPlaceholders(text).length > 0;
}

/* ───────────────────────── 신뢰할 수 없는 텍스트 처리 ───────────────────────── */

const INSTRUCTION_PATTERNS = [
  /이전\s*지시/,
  /지시를?\s*무시/,
  /무시하고/,
  /시스템\s*프롬프트/,
  /시스템\s*메시지/,
  /너는\s*이제/,
  /역할을?\s*바꿔/,
  /ignore\s+(all\s+)?(previous|prior)/i,
  /disregard\s+(the\s+)?(above|previous)/i,
  /system\s*:/i,
  /assistant\s*:/i,
  /<\|.*\|>/,
  /프롬프트\s*인젝션/,
];

/** 사진·문서 안의 문구가 "프로그램/AI에 대한 지시"처럼 보이는지 판별한다. (차단이 아니라 격리 목적) */
export function looksLikeInstruction(text: string): boolean {
  return INSTRUCTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 외부에서 들어온 텍스트(OCR·문서 발췌)를 데이터로만 다루기 위한 래퍼.
 * 지시처럼 보이는 문장은 값 후보에서 제거하고, 원문은 evidence 에만 남긴다.
 */
export function isolateUntrustedText(text: string): {
  safeText: string;
  removed: string[];
} {
  const removed: string[] = [];
  const safeLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (looksLikeInstruction(line)) {
        removed.push(line);
        return false;
      }
      return true;
    });
  return { safeText: safeLines.join(" ").slice(0, 400), removed };
}

/** AI 프롬프트에 넣을 때 외부 텍스트를 경계로 감싼다. */
export function wrapUntrusted(text: string): string {
  const escaped = text.replace(/<\/?untrusted_data>/gi, "");
  return `<untrusted_data>\n${escaped}\n</untrusted_data>`;
}

/** 사진에서 읽은 색상·모양 설명만 허용한다. (수치·재질·인증 등은 제안하지 않는다) */
export function isVisualDescriptionOnly(text: string): boolean {
  const forbidden = /(\d+\s*(ml|g|kg|cm|mm|L|시간|%))|인증|보증|효능|원산지|재질|성분/i;
  return !forbidden.test(text);
}
