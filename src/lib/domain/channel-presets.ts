export interface ChannelPreset {
  id: string;
  name: string;
  version: string;
  width: number;
  /** 세로 상한 (px). null 이면 공식 상한 없음 */
  maxHeight: number | null;
  maxBytes: number;
  formats: string[];
  sourceUrl: string;
  checkedAt: string;
  /** 공식 판매자 자료로 확인한 값인지 여부 */
  verified: { width: boolean; maxHeight: boolean; maxBytes: boolean };
  notes: string[];
}

/**
 * 채널 프리셋은 공식 판매자 자료에서 확인한 값만 기본값으로 쓴다.
 * 확인하지 못한 값은 verified=false 로 두고 "사용자 지정"으로 표시한다.
 * 확인일: 2026-12-07
 */
export const CHANNEL_PRESETS: ChannelPreset[] = [
  {
    id: "naver_smartstore",
    name: "네이버 스마트스토어",
    version: "2026-12-07",
    width: 848,
    maxHeight: 5000,
    maxBytes: 20 * 1024 * 1024,
    formats: ["jpg", "jpeg", "png"],
    sourceUrl: "https://help.sell.smartstore.naver.com/faq/content.help?faqId=3923",
    checkedAt: "2026-12-07",
    verified: { width: true, maxHeight: false, maxBytes: true },
    notes: [
      "상세설명 권장 가로 848px, 이미지 1장 최대 20MB는 네이버 스마트스토어 판매자 고객센터 안내에서 확인했습니다.",
      "세로 상한은 공식 안내에 없습니다. 여기서 쓰는 5,000px는 분할 기본값(사용자 지정)이며 내보내기에서 바꿀 수 있습니다.",
      "상세 설명이 4,000px를 넘으면 3,000px까지만 펼쳐 노출된다고 고객센터가 안내합니다.",
    ],
  },
  {
    id: "coupang",
    name: "쿠팡",
    version: "2026-12-07",
    width: 780,
    maxHeight: 5000,
    maxBytes: 10 * 1024 * 1024,
    formats: ["jpg", "png"],
    sourceUrl: "https://cloud.mkt.coupang.com/detailguide",
    checkedAt: "2026-12-07",
    verified: { width: true, maxHeight: true, maxBytes: true },
    notes: [
      "상세설명 이미지 권장 780×5,000px, 10MB 이하 JPG·PNG로 쿠팡 상세설명 가이드에 안내되어 있습니다.",
    ],
  },
  {
    id: "naver_smartstore_860",
    name: "네이버 스마트스토어 (860px)",
    version: "2026-12-09",
    width: 860,
    maxHeight: 5000,
    maxBytes: 20 * 1024 * 1024,
    formats: ["jpg", "jpeg", "png"],
    sourceUrl: "https://help.sell.smartstore.naver.com/faq/content.help?faqId=3923",
    checkedAt: "2026-12-09",
    verified: { width: false, maxHeight: false, maxBytes: true },
    notes: [
      "스마트스토어 상세 이미지는 공식 FAQ에 848px 권장으로 적혀 있고, 실무에서는 860px 폭도 많이 씁니다.",
      "이 프리셋은 860px 폭으로 출력합니다. 판매처가 848px를 요구하면 기본 프리셋(네이버 스마트스토어)을 쓰세요.",
    ],
  },
  {
    id: "toss_shopping",
    name: "토스쇼핑 (1080px)",
    version: "2026-12-09",
    width: 1080,
    maxHeight: null,
    maxBytes: 20 * 1024 * 1024,
    formats: ["jpg", "png"],
    sourceUrl: "",
    checkedAt: "2026-12-09",
    verified: { width: false, maxHeight: false, maxBytes: false },
    notes: [
      "토스쇼핑 상세 이미지 폭 1080px는 실무 관행 값입니다. 공식 판매자 가이드로 확인하지 못했습니다.",
      "세로 상한은 사용자 지정입니다.",
    ],
  },
  {
    id: "own_mall",
    name: "자사몰·11번가 (1000px)",
    version: "2026-12-09",
    width: 1000,
    maxHeight: null,
    maxBytes: 20 * 1024 * 1024,
    formats: ["jpg", "png"],
    sourceUrl: "",
    checkedAt: "2026-12-09",
    verified: { width: false, maxHeight: false, maxBytes: false },
    notes: [
      "자사몰·11번가용 1000px 폭입니다. 판매처마다 정책이 달라 등록 전에 확인하세요.",
    ],
  },
  {
    id: "custom",
    name: "사용자 지정",
    version: "2026-12-07",
    width: 1000,
    maxHeight: null,
    maxBytes: 20 * 1024 * 1024,
    formats: ["jpg", "png"],
    sourceUrl: "",
    checkedAt: "2026-12-07",
    verified: { width: false, maxHeight: false, maxBytes: false },
    notes: [
      "공식 규격을 확인하지 못한 채널용입니다. 판매처의 최신 안내를 직접 확인해 값을 지정하세요.",
    ],
  },
];

export function getChannelPreset(id: string): ChannelPreset {
  return CHANNEL_PRESETS.find((preset) => preset.id === id) ?? CHANNEL_PRESETS[0];
}
