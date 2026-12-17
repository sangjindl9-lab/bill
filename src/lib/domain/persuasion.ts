import type { AnyBlock, BlockType } from "./types";

/**
 * 한국형 13섹션 설득 구조 (감정 여정)
 *
 * Hero → Pain → Problem → Story → Solution → How → Proof → Authority →
 * Benefits → Risk → Compare → Filter → CTA
 *
 * 참고 오픈소스 `NewTurn2017/codex-sangpye-skill` 의 13섹션 구성과 섹션별 비주얼 언어를
 * 이 제품(HTML 블록 → 이미지 출력)에 맞게 옮긴 것이다. 원본은 섹션을 AI 이미지로
 * 통째로 그려 1080×7500 합본을 만든다. 우리는 같은 감정 여정을 블록으로 세우고,
 * 사진이 필요한 곳(히어로·솔루션·혜택)만 원본 사진과 AI 컷 4장을 쓰고 나머지는
 * 카드·표·문장형 섹션으로 채운다. 그래서 13섹션이 모두 채워지면서도 AI 이미지
 * 호출 수(4장, 원가 약 800원)는 늘지 않는다.
 */

export interface JourneyStep {
  /** 1~13 — 화면에 "3/13" 처럼 표시한다 */
  step: number;
  /** 영문 식별자 (섹션 배지) */
  id: string;
  /** 이 섹션을 그리는 블록 종류 */
  blockType: BlockType;
  /** 섹션 위 짧은 영문 배지 */
  kicker: string;
  /** 한국어 섹션 이름 */
  label: string;
  /** 이 섹션이 하는 일 — 편집 화면 안내와 AI 프롬프트에 함께 쓴다 */
  purpose: string;
  /** 문장·시각 작성 지침 (원본 section_language 규칙을 한국어 카드형으로 옮김) */
  guide: string;
}

export const JOURNEY_STEPS: JourneyStep[] = [
  {
    step: 1,
    id: "hero",
    blockType: "hero",
    kicker: "HERO",
    label: "첫 화면",
    purpose: "스크롤을 멈추게 한다. 사진 한 장과 한 줄로 '이건 내 이야기'라고 느끼게 한다.",
    guide:
      "대표 사진을 화면 폭에 꽉 채우고, 아래에 큰 제목 한 줄과 부제 한두 줄. 머릿속에 쓰는 장면이 그려지는 문장을 쓴다. 여백을 아끼지 않는다.",
  },
  {
    step: 2,
    id: "pain",
    blockType: "hook",
    kicker: "PAIN",
    label: "공감",
    purpose: "고객이 겪는 불편을 먼저 짚는다. 제품 이야기는 아직 꺼내지 않는다.",
    guide:
      "고객의 하루를 그리는 제목 + 짧은 본문 + 공감 포인트 2~4개. '이런 적 있으시죠' 톤. 제품 자랑·수치·최상급 표현은 쓰지 않는다.",
  },
  {
    step: 3,
    id: "problem",
    blockType: "problem",
    kicker: "PROBLEM",
    label: "문제 정의",
    purpose: "그 불편이 왜 생기는지 3가지로 정리해 '내 문제가 맞다'고 확신시킨다.",
    guide:
      "반전 한 줄 제목 + 원인 2~3개(01/02/03 번호). 원인은 상황에 대한 설명이어야 하고, 다른 제품이나 성분·인증을 근거 없이 깎아내리지 않는다.",
  },
  {
    step: 4,
    id: "story",
    blockType: "story",
    kicker: "STORY",
    label: "전후 이야기",
    purpose: "쓰기 전과 후의 장면을 나란히 놓아 변화를 상상하게 한다.",
    guide:
      "왼쪽 BEFORE(차분하고 답답한 톤), 오른쪽 AFTER(밝고 여유 있는 톤). 전환점 한 줄로 두 장면을 잇는다. 인물·수치·후기를 만들어 넣지 않는다.",
  },
  {
    step: 5,
    id: "solution",
    blockType: "gallery",
    kicker: "IN USE",
    label: "솔루션 소개",
    purpose: "제품을 본격적으로 보여 준다. 실제 쓰는 모습과 디테일 컷으로 신뢰를 만든다.",
    guide:
      "큰 컷 1~2장 + 작은 컷 그리드. 컷 설명은 짧게. 같은 사진을 두 번 쓰지 않는다.",
  },
  {
    step: 6,
    id: "how",
    blockType: "usage",
    kicker: "HOW TO",
    label: "사용 방법",
    purpose: "'나도 쓸 수 있겠다'는 감각을 준다. 순서를 3~5단계로 보여 준다.",
    guide:
      "번호가 붙은 단계 목록. 각 단계는 짧은 한 문장. 마지막에 활용 팁 한 줄(선택).",
  },
  {
    step: 7,
    id: "proof",
    blockType: "proof",
    kicker: "PROOF",
    label: "확인 포인트",
    purpose: "말이 아니라 눈으로 확인되는 것을 모아 보여 준다.",
    guide:
      "사진에서 확인되는 특징 3~4개를 체크 카드로. 실제 구매 후기를 지어내지 않는다. 후기 칸은 비워 두고 판매자가 직접 넣는다.",
  },
  {
    step: 8,
    id: "authority",
    blockType: "authority",
    kicker: "BRAND",
    label: "만든 사람의 기준",
    purpose: "누가 어떤 기준으로 만들었는지 보여 신뢰를 만든다.",
    guide:
      "브랜드·제작자의 기준을 3~4개 짧은 문장으로. 수상·특허·인증·연혁은 승인된 사실에 있을 때만 쓴다.",
  },
  {
    step: 9,
    id: "benefits",
    blockType: "points",
    kicker: "BENEFIT",
    label: "혜택",
    purpose: "이 제품을 사면 얻는 것을 사진과 함께 하나씩 쌓는다.",
    guide:
      "특장점 3~4개. 사진 + 태그 + 제목 + 두 문장. 소재·마감·사용감처럼 사진에서 확인되는 것 중심.",
  },
  {
    step: 10,
    id: "risk",
    blockType: "risk",
    kicker: "GUARANTEE",
    label: "구매 안심",
    purpose: "결제 전에 남는 불안(배송·교환·문의)을 먼저 꺼내 정리한다.",
    guide:
      "항목 2~4개 카드 + 마무리 한 줄. 기간·조건 같은 숫자는 승인된 사실에 있을 때만 쓰고, 없으면 '판매처 안내 확인'으로 쓴다.",
  },
  {
    step: 11,
    id: "compare",
    blockType: "compare",
    kicker: "COMPARE",
    label: "비교",
    purpose: "'그냥 싼 것'과 '이 제품'의 차이를 한 표로 보여 준다.",
    guide:
      "3열 표(항목 / 흔히 겪는 경우 / 이 제품). 특정 브랜드나 경쟁 제품을 지목해 비교하지 않고, 상황과 이 제품의 특징만 쓴다.",
  },
  {
    step: 12,
    id: "filter",
    blockType: "filter",
    kicker: "FOR YOU",
    label: "대상 필터",
    purpose: "맞는 사람과 아닌 사람을 나눠, 맞는 사람의 확신을 높인다.",
    guide:
      "추천 2~4개(체크)와 신중히 볼 경우 2~3개(빼기). 과장 없이 담백하게. 없는 효능·보장을 만들지 않는다.",
  },
  {
    step: 13,
    id: "cta",
    blockType: "cta",
    kicker: "ORDER",
    label: "마지막 안내",
    purpose: "읽은 사람이 마지막으로 할 행동을 한 번만 분명히 말한다.",
    guide:
      "큰 제목 + 한두 문장 + 버튼 모양 라벨 + 짧은 안내. 가짜 마감·재고 압박·할인율을 만들지 않는다.",
  },
];

/** 사진이 들어가는 섹션 (나머지는 카드·표·문장형) */
export const PHOTO_SECTIONS: BlockType[] = ["hero", "gallery", "points"];

/** 13섹션에 붙는 보조 섹션 — 상품 정보·구성품·배송/교환·고정 배너 */
export const SUPPORT_BLOCK_TYPES: BlockType[] = ["spec", "components", "faq", "banner"];

/**
 * 새 프로젝트를 만들 때 블록을 세우는 순서.
 * 13섹션 감정 여정을 그대로 따르고, 정보형 섹션(상품 정보·구성품·FAQ)은
 * 설득이 끝난 뒤 확인 단계에 놓는다.
 */
export const DETAIL_BLOCK_ORDER: BlockType[] = [
  "hero", // 1 Hero
  "hook", // 2 Pain
  "problem", // 3 Problem
  "story", // 4 Story
  "gallery", // 5 Solution
  "usage", // 6 How
  "proof", // 7 Proof
  "authority", // 8 Authority
  "points", // 9 Benefits
  "spec", // 상품 정보 (보조)
  "risk", // 10 Risk
  "compare", // 11 Compare
  "filter", // 12 Filter
  "components", // 구성품·주의 (보조)
  "faq", // 배송·교환 (보조)
  "cta", // 13 CTA
];

export function journeyStepFor(type: BlockType): JourneyStep | null {
  return JOURNEY_STEPS.find((step) => step.blockType === type) ?? null;
}

/** "3/13 · 문제 정의" 처럼 편집 화면에 붙일 짧은 라벨 */
export function journeyLabelFor(type: BlockType): string | null {
  const step = journeyStepFor(type);
  return step ? `${step.step}/13 · ${step.label}` : null;
}

export interface JourneyCoverageItem {
  step: number;
  id: string;
  label: string;
  blockType: BlockType;
  present: boolean;
}

/** 지금 페이지에 13섹션이 몇 개나 채워졌는지 (검수·편집 화면 안내용) */
export function journeyCoverage(blocks: AnyBlock[]): JourneyCoverageItem[] {
  const visible = new Set(blocks.filter((block) => block.visible).map((block) => block.type));
  return JOURNEY_STEPS.map((step) => ({
    step: step.step,
    id: step.id,
    label: step.label,
    blockType: step.blockType,
    present: visible.has(step.blockType),
  }));
}

export function journeySummary(blocks: AnyBlock[]): { covered: number; total: number; missing: string[] } {
  const coverage = journeyCoverage(blocks);
  const missing = coverage.filter((item) => !item.present).map((item) => `${item.step}. ${item.label}`);
  return { covered: coverage.length - missing.length, total: coverage.length, missing };
}

/** AI 프롬프트에 붙일 13섹션 지침 블록 (섹션 이름 + 하는 일 + 작성 지침) */
export function journeyPromptBlock(): string {
  return JOURNEY_STEPS.map(
    (step) => `${step.step}) ${step.id.toUpperCase()} (${step.label}) — ${step.purpose} 지침: ${step.guide}`,
  ).join("\n");
}
