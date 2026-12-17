import type { Template } from "./templates";
import {
  BLOCK_DATA_SCHEMAS,
  type AnyBlock,
  type BlockData,
  type BlockStyle,
  type BlockType,
} from "./types";

export function defaultStyle(template: Template, index = 0): BlockStyle {
  return {
    backgroundColor: index % 2 === 0 ? template.palette.background : "#ffffff",
    textColor: template.palette.text,
    accentColor: template.palette.primary,
    fontFamily: template.fontFamily,
    fontScale: 1,
    paddingY: 48,
    align: "left",
  };
}

export function emptyDataFor(type: BlockType): AnyBlock["data"] {
  switch (type) {
    case "hero":
      return { heading: "상품명 미확인", subheading: "", imagePhotoId: null, badge: "" };
    case "hook":
      return { eyebrow: "WHY THIS", title: "이런 순간에 필요했어요", body: "", bullets: [] };
    case "problem":
      return { title: "왜 그랬을까요", body: "", causes: [] };
    case "story":
      return {
        title: "쓰기 전과 후",
        beforeLabel: "BEFORE",
        beforeBody: "",
        afterLabel: "AFTER",
        afterBody: "",
        turn: "",
        photoId: null,
      };
    case "points":
      return { title: "이런 점이 좋아요", items: [] };
    case "gallery":
      return { title: "자세히 보기", kicker: "", items: [] };
    case "usage":
      return { title: "사용 방법", steps: [] };
    case "spec":
      return { title: "상품 정보", rows: [], showOptions: true };
    case "proof":
      return { title: "확인해 보세요", body: "", highlights: [], quotes: [] };
    case "authority":
      return { title: "만든 사람의 기준", body: "", name: "", role: "", points: [] };
    case "risk":
      return { title: "안심하고 받으세요", body: "", items: [], note: "" };
    case "compare":
      return { title: "무엇이 다른가요", beforeLabel: "흔히 겪는 경우", afterLabel: "이 제품", rows: [] };
    case "filter":
      return {
        title: "이 제품이 맞는 사람",
        recommendTitle: "이런 분께 맞아요",
        recommend: [],
        cautionTitle: "이런 분은 천천히 보세요",
        caution: [],
      };
    case "cta":
      return { title: "지금 확인해 보세요", body: "", buttonLabel: "장바구니 담기", note: "" };
    case "components":
      return { title: "구성품과 주의사항", items: [], cautions: [] };
    case "faq":
      return { title: "배송·교환 안내", items: [], shipping: "", exchange: "" };
    case "banner":
      return { imagePhotoId: null, name: "고정 배너", linkUrl: "", position: "bottom", bannerId: "" };
    default:
      return { title: "블록", items: [] };
  }
}

export function createBlock(type: BlockType, template: Template, orderIndex: number): AnyBlock {
  return {
    id: "",
    projectId: "",
    type,
    orderIndex,
    visible: true,
    data: emptyDataFor(type),
    style: defaultStyle(template, orderIndex),
    factRefs: [],
    recheck: false,
    recheckReason: null,
    updatedAt: new Date().toISOString(),
  } as unknown as AnyBlock;
}

export function validateBlockData<T extends BlockType>(
  type: T,
  data: unknown,
): { ok: true; data: BlockData[T] } | { ok: false; message: string } {
  const schema = BLOCK_DATA_SCHEMAS[type];
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    return {
      ok: false,
      message: `${first?.path.join(".") ?? "data"}: ${first?.message ?? "형식 오류"}`,
    };
  }
  return { ok: true, data: result.data as BlockData[T] };
}

/** 블록에 들어 있는 모든 문자열 (검수·주장 탐지용) */
export function blockStrings(block: AnyBlock): string[] {
  const data = block.data as Record<string, unknown>;
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (value.trim()) out.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk(data);
  return out;
}

export function blockPlainText(block: AnyBlock): string {
  return blockStrings(block).join("\n");
}

export function blockSummary(block: AnyBlock): string {
  switch (block.type) {
    case "hero":
      return block.data.heading;
    case "hook":
      return `${block.data.title} · ${block.data.bullets.length}개`;
    case "points":
      return `${block.data.title} · ${block.data.items.length}개`;
    case "problem":
      return `${block.data.title} · 원인 ${block.data.causes.length}개`;
    case "story":
      return `${block.data.title} · ${block.data.beforeLabel}→${block.data.afterLabel}`;
    case "proof":
      return `${block.data.title} · 확인 ${block.data.highlights.length}개`;
    case "authority":
      return `${block.data.title} · 기준 ${block.data.points.length}개`;
    case "risk":
      return `${block.data.title} · 안내 ${block.data.items.length}개`;
    case "compare":
      return `${block.data.title} · ${block.data.rows.length}행`;
    case "filter":
      return `${block.data.title} · 추천 ${block.data.recommend.length}개`;
    case "cta":
      return `${block.data.title} · ${block.data.buttonLabel}`;
    case "gallery":
      return `${block.data.title} · 사진 ${block.data.items.length}장`;
    case "usage":
      return `${block.data.title} · ${block.data.steps.length}단계`;
    case "spec":
      return `${block.data.title} · ${block.data.rows.length}행`;
    case "components":
      return `${block.data.title} · 구성 ${block.data.items.length}개`;
    case "faq":
      return `${block.data.title} · ${block.data.items.length}문항`;
    case "banner":
      return `${block.data.name || "고정 배너"} · ${block.data.position === "top" ? "상단" : "하단"}`;
  }
}
