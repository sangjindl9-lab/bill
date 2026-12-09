export interface ShowcaseItem {
  id: string;
  category: string;
  product: string;
  hook: string;
  image: string;
  specs: string[];
  points: string[];
  inputNote: string;
}

/**
 * 랜딩 쇼케이스용 디자인 예시 — 실제 상품이 아니라 화면 구성을 보여 주는 샘플입니다.
 */
export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: "fashion",
    category: "패션 · 잡화",
    product: "데일리 소프트 레더 크로스백",
    hook: "가볍게 들고 나기 좋은, 매일 쓰는 가방",
    image: "/landing/cat-fashion.webp",
    specs: ["가로 22cm", "숄더 스트랩 탈부착", "안감 포켓 2개"],
    points: [
      "부드러운 소재로 데일리하게 들기 좋은 크로스백",
      "스트랩을 빼고 클러치처럼도 연출",
      "수납 칸이 나뉘어 소지품이 정리되는 구성",
    ],
    inputNote: "상품 사진 1장",
  },
  {
    id: "beauty",
    category: "뷰티 · 스킨케어",
    product: "세라마이드 배리어 세럼",
    hook: "매일 아침, 한 방울로 시작하는 루틴",
    image: "/landing/cat-beauty.webp",
    specs: ["30mL", "무향", "매일 사용"],
    points: [
      "산뜻하게 흡수되는 가벼운 제형",
      "아침·저녁 루틴에 더하는 한 단계",
      "단정한 용기로 선물용으로도 잘 어울리는 구성",
    ],
    inputNote: "상품 사진 1장",
  },
  {
    id: "living",
    category: "리빙 · 가전",
    product: "모닝 라이트 세라믹 스탠드",
    hook: "방의 온도를 바꾸는 작은 조명",
    image: "/landing/cat-living.webp",
    specs: ["높이 32cm", "세라믹 소재", "린넨 셰이드"],
    points: [
      "따뜻한 빛으로 침실·거실 분위기를 정돈",
      "매트한 세라믹 질감의 단정한 실루엣",
      "협탁·서재 어디에나 어울리는 크기",
    ],
    inputNote: "상품 사진 1장",
  },
];
