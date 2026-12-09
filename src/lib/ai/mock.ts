import sharp from "sharp";
import type { ProductAnalysis } from "./productAnalysis";
import type { SalesCopy } from "./salesCopy";

/**
 * 테스트용 고정 응답.
 * NDP_AI_MOCK=1 일 때만 쓰이며, 외부 호출·비용이 전혀 없다.
 * 생성 이미지에는 MOCK 표시를 넣어 실제 결과와 섞이지 않게 한다.
 */

export const MOCK_ANALYSIS: ProductAnalysis = {
  productNameKo: "데일리 캔버스 토트백",
  category: "패션잡화 > 가방",
  productType: "토트백",
  wearable: true,
  mainProduct: "light blue canvas tote bag with pale blue leather handles and trim",
  colors: ["연보라빛 블루", "브라운"],
  materials: ["겉보기 캔버스 천"],
  details: ["가죽 손잡이", "측면 D링", "안감 포켓"],
  styleKeywords: ["데일리", "미니멀", "출근룩"],
  targetCustomer: "출퇴근과 주말 외출에 가방 하나를 쓰는 20~30대",
  usageScenes: ["출근길", "주말 카페", "여행"],
  sellingPoints: ["노트북이 들어가는 넉넉한 수납", "어깨가 편한 넓은 손잡이"],
  cautions: ["물세탁은 피해 주세요"],
  sizeHint: "A4 노트북이 들어가는 미디엄 사이즈",
  subjectType: "fashion",
  categoryKey: "fashion",
  galleryKicker: "LOOKBOOK",
  galleryTitle: "착용·연출 컷",
  usageTitle: "착용·보관 안내",
  textCandidates: [
    { kind: "brand", label: "브랜드", value: "MOCK BAG" },
    { kind: "model", label: "모델명", value: "TOTE-01" },
  ],
  notes: ["테스트용 고정 분석 결과입니다."],
};

export const MOCK_COPY: SalesCopy = {
  hero: {
    badge: "DAILY TOTE",
    headline: "매일 드는 가방은 가볍고 단단해야 하니까",
    subheading: "출근길 노트북부터 주말 소지품까지, 하나로 정리되는 데일리 토트백입니다.",
  },
  hook: {
    eyebrow: "WHY THIS",
    title: "가방을 바꾸면 아침이 조금 가벼워집니다",
    body: "매일 드는 가방은 예쁜 것보다 오래 편한 것이 중요합니다. 넓은 손잡이와 단단한 형태로 하루 종일 부담이 적습니다.",
    bullets: ["노트북과 물병을 함께 수납", "어깨에 부담이 적은 넓은 손잡이", "출근과 주말 모두 어울리는 색"],
    detailTitle: "하나로 충분한 수납",
    detailBody:
      "단단한 캔버스 원단에 가죽 손잡이를 더해 형태가 쉽게 무너지지 않습니다. 안쪽 포켓에는 작은 소지품을 따로 정리할 수 있고, 넉넉한 폭 덕분에 노트북과 파일을 함께 넣어도 여유가 남습니다.",
  },
  points: [
    { tag: "MATERIAL", title: "단단한 캔버스", body: "매일 들고 다녀도 형태가 쉽게 무너지지 않습니다." },
    { tag: "DETAIL", title: "가죽 손잡이", body: "어깨에 닿는 부분을 부드럽게 마감해 부담을 줄였습니다." },
    { tag: "DAILY", title: "넉넉한 수납", body: "노트북과 물병을 함께 넣어도 여유가 남습니다." },
  ],
  usage: { title: "이렇게 들어요", steps: ["노트북을 먼저 넣고", "안쪽 포켓에 작은 소지품을 정리하고", "손잡이를 어깨에 걸어 줍니다"] },
  styling: { title: "스타일링", body: "셔츠와 슬랙스에는 단정하게, 니트와 데님에는 편안하게 어울립니다." },
  spec: [
    { label: "소재", value: "캔버스, 가죽" },
    { label: "수납", value: "A4 노트북 수납 가능" },
  ],
  components: ["본체"],
  cautions: ["물세탁은 피하고 부분 세척해 주세요."],
  faq: [
    { q: "노트북이 들어가나요?", a: "A4 크기 노트북이 들어가고도 여유가 있습니다." },
    { q: "세탁은 어떻게 하나요?", a: "물세탁은 피하고 오염 부위만 부분 세척해 주세요." },
    { q: "어떤 옷에 어울리나요?", a: "셔츠·슬랙스부터 니트·데님까지 두루 어울립니다." },
  ],
  shipping: "결제 후 순차 발송되며, 정확한 일정은 결제 화면에서 확인하실 수 있습니다.",
  exchange: "수령 후 상품에 문제가 있으면 고객센터로 문의해 주세요.",
  keywords: ["토트백", "캔버스가방", "출근가방"],
};

/** 테스트용 컷 이미지 (MOCK 표시 포함) — 컷마다 다른 그림이라 중복 판정 테스트에도 쓸 수 있다. */
export async function mockCutImage(
  kind: "hero" | "usage" | "detail" | "extra",
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const width = 1024;
  const height = kind === "detail" || kind === "extra" ? 1024 : 1536;
  const label =
    kind === "detail" ? "DETAIL CUT" : kind === "usage" ? "USAGE CUT" : kind === "extra" ? "EXTRA CUT" : "HERO CUT";
  const gradient =
    kind === "hero"
      ? ["#cfd8ea", "#e9e4da", "#c8d2e6"]
      : kind === "usage"
        ? ["#d9e6d4", "#f1ede2", "#bcd0c4"]
        : kind === "detail"
          ? ["#3d4450", "#7a8391", "#22272f"]
          : ["#f2dfc8", "#efe6da", "#d9c3a8"];
  const motif =
    kind === "hero"
      ? `<rect x="${width / 2 - 210}" y="${height / 2 - 260}" width="420" height="520" rx="26" fill="#b8c6e2" stroke="#8fa3c9" stroke-width="4"/>`
      : kind === "usage"
        ? `<circle cx="${width / 2}" cy="${height / 2}" r="230" fill="#b6c9b3" stroke="#7d9a79" stroke-width="6"/><rect x="${width / 2 - 120}" y="${height / 2 + 250}" width="240" height="90" rx="12" fill="#9bb198"/>`
        : kind === "detail"
          ? `<g stroke="#8b95a4" stroke-width="5">${Array.from({ length: 9 })
              .map((_, index) => `<line x1="80" y1="${140 + index * 84}" x2="${width - 80}" y2="${140 + index * 84}" />`)
              .join("")}</g><circle cx="${width / 2}" cy="${height / 2}" r="120" fill="none" stroke="#c9d3e0" stroke-width="8"/>`
          : `<rect x="90" y="120" width="380" height="300" rx="18" fill="#e5d3bb" stroke="#b99f7f" stroke-width="5"/><rect x="520" y="200" width="300" height="220" rx="14" fill="#f6efe3" stroke="#c8b296" stroke-width="5"/><circle cx="300" cy="720" r="120" fill="#e8d8c3" stroke="#bda88c" stroke-width="5"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${gradient[0]}"/>
        <stop offset="60%" stop-color="${gradient[1]}"/>
        <stop offset="100%" stop-color="${gradient[2]}"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    ${motif}
    <text x="50%" y="${height / 2 - 290}" font-family="sans-serif" font-size="34" fill="#33415c" text-anchor="middle">MOCK ${label}</text>
    <text x="50%" y="${height / 2 + 420}" font-family="sans-serif" font-size="26" fill="#5a6a86" text-anchor="middle">TEST FIXTURE — no paid API call</text>
  </svg>`;
  const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
  return { buffer, width, height };
}
