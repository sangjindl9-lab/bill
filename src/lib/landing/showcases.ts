export interface ShowcaseCut {
  src: string;
  label: string;
}

export interface ShowcaseItem {
  id: string;
  category: string;
  product: string;
  /** 실제 AI가 만든 히어로 제목 */
  heading: string;
  /** 카드에 쓰는 짧은 설명 (생성된 카피에서 발췌) */
  summary: string;
  /** 판매자가 올린 상품 사진 1장 */
  input: string;
  inputNote: string;
  /** 실제 생성된 AI 착용·사용·디테일 컷 */
  cuts: ShowcaseCut[];
  /** 파이프라인이 만든 상세페이지 (html_zip 결과 그대로) */
  page: string;
  /** 생성된 스펙 요약 (카드용) */
  specs: string[];
  /** 생성된 특장점 제목 */
  points: string[];
  /** 어떤 모델로 만들었는지 */
  engine: string;
}

/**
 * 랜딩 쇼케이스는 "실제 파이프라인 출력"입니다.
 * 판매자 사진 1장을 넣고 gpt-image-2 착용·사용·디테일 컷 + Gemini 카피를 생성한 뒤,
 * 앱의 상세페이지 렌더러(html_zip)로 뽑은 결과물을 그대로 넣었습니다. (public/showcase/<id>/)
 */
export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: "fashion",
    category: "패션 · 잡화",
    product: "데일리 소프트 레더 크로스백",
    heading: "출근길부터 주말 데이트까지 함께하는 가방",
    summary: "군더더기 없는 미니멀한 디자인으로 어떤 옷에도 자연스럽게 어울립니다.",
    input: "/showcase/fashion/input.jpg",
    inputNote: "상품 사진 1장",
    cuts: [
      { src: "/showcase/fashion/cuts/hero.jpg", label: "착용컷" },
      { src: "/showcase/fashion/cuts/usage.jpg", label: "사용컷" },
      { src: "/showcase/fashion/cuts/detail.jpg", label: "디테일컷" },
    ],
    page: "/showcase/fashion/page/index.html",
    specs: ["패션잡화 > 가방 > 숄더백", "블랙 · 골드", "가죽"],
    points: ["매끄러운 가죽 소재", "골드 메탈 포인트", "유연한 스타일링", "데일리 수납"],
    engine: "gpt-image-2 · Gemini 3.5 Flash Lite",
  },
  {
    id: "tire",
    category: "자동차 · 타이어",
    product: "프리미엄 올시즌 타이어 235/55R19",
    heading: "도로 위를 안정감 있게 달리는 주행의 시작",
    summary: "계절 변화와 다양한 노면 환경에 맞춰 차분하게 주행을 뒷받침합니다.",
    input: "/showcase/tire/input.jpg",
    inputNote: "상품 사진 1장",
    cuts: [
      { src: "/showcase/tire/cuts/hero.jpg", label: "장착컷" },
      { src: "/showcase/tire/cuts/usage.jpg", label: "사용컷" },
      { src: "/showcase/tire/cuts/detail.jpg", label: "디테일컷" },
    ],
    page: "/showcase/tire/page/index.html",
    specs: ["자동차용품", "블랙", "사계절용"],
    points: ["세로 홈 트레드", "단단한 고무 소재", "블록 패턴 접지력", "균일한 마모"],
    engine: "gpt-image-2 · Gemini 3.5 Flash Lite",
  },
  {
    id: "beauty",
    category: "뷰티 · 스킨케어",
    product: "세라마이드 배리어 세럼",
    heading: "아침 화장대를 정돈하는 투명한 유리 용기",
    summary: "직접 만든 오일이나 아끼는 세럼을 깔끔하게 소분해 두고 사용할 수 있는 베이직한 스포이드 공병입니다.",
    input: "/showcase/beauty/input.jpg",
    inputNote: "상품 사진 1장",
    cuts: [
      { src: "/showcase/beauty/cuts/hero.jpg", label: "사용컷" },
      { src: "/showcase/beauty/cuts/usage.jpg", label: "연출컷" },
      { src: "/showcase/beauty/cuts/detail.jpg", label: "제형컷" },
    ],
    page: "/showcase/beauty/page/index.html",
    specs: ["뷰티 > 스킨케어 > 용기", "투명 · 화이트", "유리 · 플라스틱"],
    points: ["은은한 프로스트 유리", "편리한 스포이드 캡", "깔끔한 무지 디자인", "선물하기 좋은 구성"],
    engine: "gpt-image-2 · Gemini 3.5 Flash Lite",
  },
  {
    id: "living",
    category: "리빙 · 조명",
    product: "모닝 라이트 세라믹 스탠드",
    heading: "침실 협탁 위에 놓아두는 따뜻한 빛의 결",
    summary: "하루의 끝과 시작을 아늑한 색감으로 채워주는 세라믹 스탠드입니다.",
    input: "/showcase/living/input.jpg",
    inputNote: "상품 사진 1장",
    cuts: [
      { src: "/showcase/living/cuts/hero.jpg", label: "연출컷" },
      { src: "/showcase/living/cuts/usage.jpg", label: "사용컷" },
      { src: "/showcase/living/cuts/detail.jpg", label: "디테일컷" },
    ],
    page: "/showcase/living/page/index.html",
    specs: ["홈데코 > 조명 > 단스탠드", "베이지 · 골드", "세라믹 · 패브릭"],
    points: ["세라믹과 패브릭의 조화", "정교한 골드 포인트", "어디에나 어울리는 배치", "은은한 간접 조명"],
    engine: "gpt-image-2 · Gemini 3.5 Flash Lite",
  },
];
