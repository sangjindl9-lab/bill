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
    case "points":
      return { title: "이런 점이 좋아요", items: [] };
    case "gallery":
      return { title: "자세히 보기", kicker: "", items: [] };
    case "usage":
      return { title: "사용 방법", steps: [] };
    case "spec":
      return { title: "상품 정보", rows: [], showOptions: true };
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
