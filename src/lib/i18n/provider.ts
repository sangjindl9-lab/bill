import type { Locale } from "@/lib/domain/phase23";

/**
 * 다국어 번역 제공자.
 * - local_dictionary: 수치·단위를 보호한 뒤 사전 치환만 한다. 외부 호출·비용 없음.
 * - external_translate: 유료 번역 API 어댑터 자리. 기본 OFF 이며 이번 검증에서는 호출하지 않았다.
 */
export interface TranslationProvider {
  id: string;
  label: string;
  external: boolean;
  estimateCostKrw(characters: number): number;
  translate(texts: string[], target: Locale): Promise<string[]>;
}

/** 수치·단위는 번역하지 않는다. (500mL, 300g, 848px, 16.9 fl oz …) */
export const NUMBER_UNIT_PATTERN =
  /\d+(?:[.,]\d+)?\s*(?:fl\s*oz|mL|ml|ML|L|kg|g|cm|mm|px|mAh|GB|TB|W|V|%|개|매|장|원|시간|분|초|년|개월|회|겹|단|°C|℃)/g;

export function numericTokens(text: string): string[] {
  return (text.match(NUMBER_UNIT_PATTERN) ?? []).map((token) => token.trim());
}

/** 숫자·단위만 있는 토큰(원문 그대로)도 함께 잠근다. */
export function bareNumbers(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

const DICTIONARY: Record<string, { en: string; ja: string }> = {
  // 템플릿·화면 제목
  "이런 점이 좋아요": { en: "Why you'll love it", ja: "おすすめポイント" },
  "자세히 보기": { en: "See details", ja: "詳しく見る" },
  "사용 방법": { en: "How to use", ja: "使い方" },
  "상품 정보": { en: "Product details", ja: "商品情報" },
  "구성품과 주의사항": { en: "In the box & care", ja: "同梱品・注意事項" },
  "배송·교환 안내": { en: "Shipping & returns", ja: "配送・交換について" },
  "소재와 디테일": { en: "Material & details", ja: "素材とディテール" },
  "디테일 컷": { en: "Detail shots", ja: "ディテールカット" },
  "착용·보관 안내": { en: "Wear & care", ja: "着用・保管のご案内" },
  "핵심 포인트": { en: "Key points", ja: "ポイント" },
  "제품 컷": { en: "Product shots", ja: "商品カット" },
  "연결·사용 방법": { en: "Setup & usage", ja: "接続・使い方" },
  "호환·규격": { en: "Compatibility & specs", ja: "対応・仕様" },
  "상품명 미확인": { en: "Product name unverified", ja: "商品名未確認" },
  "구매 포인트 확인 필요": { en: "Purchase points need verification", ja: "おすすめポイント要確認" },
  "사용법을 입력해 주세요. (확인 필요)": {
    en: "Please add usage instructions. (needs verification)",
    ja: "使い方を入力してください。（要確認）",
  },
  "배송 정책을 입력해 주세요. (확인 필요)": {
    en: "Please add the shipping policy. (needs verification)",
    ja: "配送ポリシーを入力してください。（要確認）",
  },
  "교환·반품 정책을 입력해 주세요. (확인 필요)": {
    en: "Please add the return policy. (needs verification)",
    ja: "交換・返品ポリシーを入力してください。（要確認）",
  },
  "판매자가 확인한 특징을 입력해 주세요. (자동으로 만들지 않습니다)": {
    en: "Add the features the seller has verified. (not generated automatically)",
    ja: "販売者が確認した特徴を入力してください。（自動生成しません）",
  },
  // 사진 역할·사실 라벨
  대표컷: { en: "Main shot", ja: "メインカット" },
  정면: { en: "Front", ja: "正面" },
  측면: { en: "Side", ja: "側面" },
  뒷면: { en: "Back", ja: "背面" },
  라벨: { en: "Label", ja: "ラベル" },
  디테일: { en: "Detail", ja: "ディテール" },
  사용컷: { en: "In use", ja: "使用シーン" },
  SKU: { en: "SKU", ja: "SKU" },
  상품명: { en: "Product name", ja: "商品名" },
  브랜드: { en: "Brand", ja: "ブランド" },
  카테고리: { en: "Category", ja: "カテゴリー" },
  모델명: { en: "Model", ja: "型番" },
  "색상 옵션": { en: "Color options", ja: "カラー" },
  "사이즈 옵션": { en: "Size options", ja: "サイズ" },
  "규격/스펙": { en: "Specifications", ja: "仕様" },
  소재: { en: "Material", ja: "素材" },
  구성품: { en: "In the box", ja: "同梱品" },
  원산지: { en: "Country of origin", ja: "原産地" },
  인증: { en: "Certification", ja: "認証" },
  주의사항: { en: "Cautions", ja: "注意事項" },
  // 자주 쓰는 상품 문구
  텀블러: { en: "tumbler", ja: "タンブラー" },
  스테인리스: { en: "stainless steel", ja: "ステンレス" },
  보온: { en: "keeps warm", ja: "保温" },
  보냉: { en: "keeps cold", ja: "保冷" },
  생활용품: { en: "household goods", ja: "生活用品" },
  주방: { en: "kitchen", ja: "キッチン" },
  욕실: { en: "bathroom", ja: "バスルーム" },
  무료배송: { en: "free shipping", ja: "送料無料" },
  배송: { en: "shipping", ja: "配送" },
  교환: { en: "exchange", ja: "交換" },
  반품: { en: "returns", ja: "返品" },
  구성: { en: "contents", ja: "構成" },
  색상: { en: "color", ja: "カラー" },
  사이즈: { en: "size", ja: "サイズ" },
  용량: { en: "capacity", ja: "容量" },
  사용: { en: "use", ja: "使用" },
  상품: { en: "product", ja: "商品" },
  정보: { en: "information", ja: "情報" },
  안내: { en: "guide", ja: "案内" },
  확인: { en: "check", ja: "確認" },
  필요: { en: "needed", ja: "必要" },
  사진: { en: "photo", ja: "写真" },
  구성품과: { en: "Contents and", ja: "同梱品と" },
};

const MINOR_WORDS = Object.keys(DICTIONARY).sort((a, b) => b.length - a.length);

function protectNumbers(text: string): { protectedText: string; tokens: string[] } {
  const tokens: string[] = [];
  const protectedText = text.replace(NUMBER_UNIT_PATTERN, (match) => {
    const placeholder = `⟦${tokens.length}⟧`;
    tokens.push(match);
    return placeholder;
  });
  return { protectedText, tokens };
}

function restoreNumbers(text: string, tokens: string[]): string {
  return text.replace(/⟦(\d+)⟧/g, (_, index: string) => tokens[Number(index)] ?? "");
}

export function translateText(text: string, target: Locale): string {
  if (!text || target === "ko") return text;
  const language: "en" | "ja" = target;
  const { protectedText, tokens } = protectNumbers(text);
  const exact = DICTIONARY[protectedText];
  if (exact) return restoreNumbers(exact[language], tokens);

  let output = protectedText;
  for (const word of MINOR_WORDS) {
    if (!output.includes(word)) continue;
    const entry = DICTIONARY[word];
    output = output.split(word).join(entry[language]);
  }
  return restoreNumbers(output, tokens);
}

class LocalDictionaryProvider implements TranslationProvider {
  id = "local_dictionary";
  label = "로컬 사전(무료)";
  external = false;

  estimateCostKrw(): number {
    return 0;
  }

  async translate(texts: string[], target: Locale): Promise<string[]> {
    return texts.map((text) => translateText(text, target));
  }
}

class ExternalTranslationProvider implements TranslationProvider {
  id = "external_translate";
  label = "외부 번역 API(유료·미검증)";
  external = true;

  estimateCostKrw(characters: number): number {
    // 1000자당 30원으로 가정한 추정치 — 실제 청구와 다를 수 있다.
    return Math.max(1, Math.ceil(characters / 1000) * 30);
  }

  async translate(): Promise<string[]> {
    throw new Error(
      "외부 번역 API 실서비스 호출은 이번 검증 범위에서 제외했습니다(미검증). 로컬 사전 번역을 사용해 주세요.",
    );
  }
}

export const localTranslationProvider = new LocalDictionaryProvider();
export const externalTranslationProvider = new ExternalTranslationProvider();

export function getTranslationProvider(id?: string): TranslationProvider {
  return id === "external_translate" ? externalTranslationProvider : localTranslationProvider;
}
