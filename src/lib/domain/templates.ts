import type { BlockType } from "./types";

export interface Template {
  id: "living" | "fashion" | "digital";
  name: string;
  version: string;
  description: string;
  palette: {
    primary: string;
    accent: string;
    background: string;
    text: string;
  };
  fontFamily: string;
  blockOrder: BlockType[];
  labels: {
    hook: string;
    points: string;
    gallery: string;
    usage: string;
    spec: string;
    components: string;
    faq: string;
  };
}

export const TEMPLATE_VERSION = "1.0.0";

export const TEMPLATES: Template[] = [
  {
    id: "living",
    name: "생활용품",
    version: TEMPLATE_VERSION,
    description: "텀블러·주방·욕실처럼 생활에서 쓰는 물건에 맞춘 차분한 구성",
    palette: {
      primary: "#0f172a",
      accent: "#2563eb",
      background: "#f8fafc",
      text: "#0f172a",
    },
    fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif",
    blockOrder: ["hero", "hook", "points", "gallery", "usage", "spec", "components", "faq"],
    labels: {
      hook: "이런 순간에 필요했어요",
      points: "이런 점이 좋아요",
      gallery: "실제 사용 모습",
      usage: "사용 방법",
      spec: "상품 정보",
      components: "구성품과 주의사항",
      faq: "배송·교환 안내",
    },
  },
  {
    id: "fashion",
    name: "패션잡화",
    version: TEMPLATE_VERSION,
    description: "가방·지갑·액세서리처럼 소재와 디테일이 중요한 상품 구성",
    palette: {
      primary: "#191919",
      accent: "#a87c4f",
      background: "#f7f5f1",
      text: "#1b1b1b",
    },
    fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif",
    blockOrder: ["hero", "hook", "gallery", "points", "spec", "usage", "components", "faq"],
    labels: {
      hook: "매일 손이 가는 이유",
      points: "소재와 디테일",
      gallery: "착용·연출 컷",
      usage: "착용·보관 안내",
      spec: "상품 정보",
      components: "구성품과 주의사항",
      faq: "배송·교환 안내",
    },
  },
  {
    id: "digital",
    name: "디지털 액세서리",
    version: TEMPLATE_VERSION,
    description: "케이블·거치대·케이스처럼 규격 확인이 중요한 상품 구성",
    palette: {
      primary: "#10243e",
      accent: "#2f7de1",
      background: "#f6f8fb",
      text: "#101828",
    },
    fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif",
    blockOrder: ["hero", "hook", "points", "spec", "gallery", "usage", "components", "faq"],
    labels: {
      hook: "이런 순간에 필요했어요",
      points: "핵심 포인트",
      gallery: "제품 컷",
      usage: "연결·사용 방법",
      spec: "호환·규격",
      components: "구성품과 주의사항",
      faq: "배송·교환 안내",
    },
  },
];

export function getTemplate(id: string): Template {
  return TEMPLATES.find((template) => template.id === id) ?? TEMPLATES[0];
}
