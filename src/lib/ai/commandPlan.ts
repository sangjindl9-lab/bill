import { randomUUID } from "node:crypto";
import { z } from "zod";
import { localEdit, sanitize } from "./chatEdit";
import { defaultStyle, validateBlockData } from "@/lib/domain/blocks";
import type { AnyBlock, BlockStyle, BlockType, PaletteOverride } from "@/lib/domain/types";
import { TEMPLATES, getTemplate, type Template } from "@/lib/domain/templates";

/**
 * 통합 AI 명령 — 한 번의 자연어 지시를 4가지 변경(문구·색상·스타일·배치)으로 나눠 적용한다.
 * 이 파일은 DB 없이 돌아가는 순수 로직만 담는다(단위 테스트 대상).
 */

export interface CopyPatch {
  blockId: string;
  data: Record<string, unknown>;
}

export interface ThemePatch {
  primary?: string;
  accent?: string;
  background?: string;
  text?: string;
  mood?: string;
}

export type StyleAlign = "left" | "center" | "right";

export interface StylePatch {
  blockId: string;
  fontScale?: number;
  textColor?: string;
  bgColor?: string;
  accentColor?: string;
  align?: StyleAlign;
  paddingY?: number;
  imageLayout?: "cover" | "card";
  imageRadius?: number;
}

export const LAYOUT_OPS = [
  "moveUp",
  "moveDown",
  "moveBefore",
  "moveAfter",
  "hide",
  "show",
  "duplicate",
  "delete",
] as const;
export type LayoutOp = (typeof LAYOUT_OPS)[number];

export interface LayoutPatch {
  blockId: string;
  op: LayoutOp;
  relativeToBlockId?: string | null;
}

export interface CommandPlan {
  copyPatches: CopyPatch[];
  themePatch: ThemePatch | null;
  stylePatches: StylePatch[];
  layoutPatches: LayoutPatch[];
  note?: string;
}

export type CommandChangeKind = "copy" | "theme" | "style" | "layout";

export interface CommandChange {
  kind: CommandChangeKind;
  blockId: string | null;
  label: string;
  detail: string;
}

export interface AppliedCommand {
  blocks: AnyBlock[];
  palette: PaletteOverride | null;
  changes: CommandChange[];
  skipped: string[];
}

/* ───────────────────────────── 색상 ───────────────────────────── */

export const NAMED_COLORS: Record<string, string> = {
  네이비: "#1B2A4A",
  남색: "#1B2A4A",
  navy: "#1B2A4A",
  골드: "#C8A165",
  금색: "#C8A165",
  gold: "#C8A165",
  베이지: "#F1E6D2",
  beige: "#F1E6D2",
  아이보리: "#F6F1E7",
  크림: "#F7F2E8",
  블랙: "#111111",
  검정: "#111111",
  검은색: "#111111",
  black: "#111111",
  화이트: "#FFFFFF",
  흰색: "#FFFFFF",
  white: "#FFFFFF",
  민트: "#7FD1B9",
  mint: "#7FD1B9",
  파스텔: "#F6E7EF",
  그레이: "#6B7280",
  회색: "#6B7280",
  브라운: "#6B4F3A",
  갈색: "#6B4F3A",
  레드: "#C0392B",
  빨강: "#C0392B",
  그린: "#1F6F4A",
  초록: "#1F6F4A",
  블루: "#2F5FD0",
  파랑: "#2F5FD0",
  퍼플: "#6B4FA0",
  보라: "#6B4FA0",
  오렌지: "#E07B39",
  주황: "#E07B39",
  차콜: "#2B2F36",
  다크그레이: "#2B2F36",
};

export function normalizeColor(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    if (trimmed.length === 4) {
      const [, r, g, b] = trimmed;
      return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
    }
    return trimmed.toUpperCase();
  }
  const key = trimmed.replace(/\s/g, "").toLowerCase();
  const named = NAMED_COLORS[key] ?? Object.entries(NAMED_COLORS).find(([name]) => name.toLowerCase() === key)?.[1];
  return named ?? null;
}

function rgbOf(hex: string): [number, number, number] | null {
  const normalized = normalizeColor(hex);
  if (!normalized) return null;
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16),
  ];
}

export function luminance(hex: string): number {
  const rgb = rgbOf(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isDarkColor(hex: string): boolean {
  return luminance(hex) < 0.45;
}

/** 어두운 배경 위에서 읽히는 글자색 */
export function readableOn(hex: string): string {
  return isDarkColor(hex) ? "#F5F3EE" : "#1C1B19";
}

/* ───────────────────────────── 명령 계획 스키마 ───────────────────────────── */

const remoteSchema = z.object({
  copy: z
    .array(z.object({ block: z.string().min(1), data: z.record(z.unknown()) }))
    .max(12)
    .optional(),
  theme: z
    .object({
      primary: z.string().optional(),
      accent: z.string().optional(),
      background: z.string().optional(),
      text: z.string().optional(),
      mood: z.string().max(40).optional(),
    })
    .optional(),
  style: z
    .array(
      z.object({
        block: z.string().min(1),
        fontScale: z.number().optional(),
        textColor: z.string().optional(),
        bgColor: z.string().optional(),
        accentColor: z.string().optional(),
        align: z.enum(["left", "center", "right"]).optional(),
        paddingY: z.number().optional(),
        imageLayout: z.enum(["cover", "card"]).optional(),
        imageRadius: z.number().optional(),
      }),
    )
    .max(12)
    .optional(),
  layout: z
    .array(
      z.object({
        block: z.string().min(1),
        op: z.string().min(2).max(20),
        relativeTo: z.string().optional(),
      }),
    )
    .max(12)
    .optional(),
  note: z.string().max(200).optional(),
});

export type RemotePlan = z.infer<typeof remoteSchema>;

/** AI 응답 문자열 → 검증된 원시 계획 */
export function parseRemotePlan(text: string): RemotePlan {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI 응답을 읽지 못했습니다.");
  const parsed = remoteSchema.safeParse(JSON.parse(text.slice(start, end + 1)));
  if (!parsed.success) throw new Error(`AI 응답 형식이 올바르지 않습니다: ${parsed.error.issues[0]?.message ?? "형식 오류"}`);
  return parsed.data;
}

/* ───────────────────────────── 블록 참조 해석 ───────────────────────────── */

export const BLOCK_WORDS: { type: BlockType; words: string[] }[] = [
  { type: "hero", words: ["표지", "대표이미지", "대표이미지", "히어로", "첫화면", "메인사진", "커버"] },
  { type: "hook", words: ["후킹", "공감", "도입", "인트로", "첫문단"] },
  { type: "points", words: ["특장점", "포인트", "장점", "구매포인트", "셀링"] },
  { type: "gallery", words: ["화보", "갤러리", "룩북", "연출컷", "사진섹션", "이미지섹션"] },
  { type: "usage", words: ["사용법", "사용방법", "활용법", "사용순서"] },
  { type: "spec", words: ["스펙", "상품정보", "옵션", "규격", "스펙표", "정보표"] },
  { type: "components", words: ["구성품", "주의사항", "주의"] },
  { type: "faq", words: ["faq", "배송", "교환", "반품", "문의"] },
];

function squash(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

/** "사용법", "스펙표" 처럼 블록을 가리키는 말을 찾아 종류·위치를 돌려준다. */
export function findBlockMentions(instruction: string): { type: BlockType; index: number }[] {
  const text = squash(instruction);
  const found = new Map<BlockType, number>();
  for (const entry of BLOCK_WORDS) {
    for (const word of entry.words) {
      const index = text.indexOf(squash(word));
      if (index < 0) continue;
      const current = found.get(entry.type);
      if (current === undefined || index < current) found.set(entry.type, index);
    }
  }
  return [...found.entries()]
    .map(([type, index]) => ({ type, index }))
    .sort((a, b) => a.index - b.index);
}

/** AI 가 준 블록 참조(id 또는 종류 이름)를 실제 블록으로 바꾼다. */
export function resolveBlockRef(blocks: AnyBlock[], ref: string): AnyBlock | null {
  const value = ref.trim();
  if (!value) return null;
  const byId = blocks.find((block) => block.id === value);
  if (byId) return byId;
  const lower = value.toLowerCase();
  const byType = blocks.find((block) => block.type.toLowerCase() === lower);
  if (byType) return byType;
  const typeByName: Record<string, BlockType> = {
    hero: "hero",
    표지: "hero",
    hook: "hook",
    후킹: "hook",
    points: "points",
    특장점: "points",
    gallery: "gallery",
    화보: "gallery",
    usage: "usage",
    사용법: "usage",
    spec: "spec",
    스펙: "spec",
    components: "components",
    구성품: "components",
    faq: "faq",
  };
  const mapped = typeByName[lower];
  if (mapped) return blocks.find((block) => block.type === mapped) ?? null;
  return null;
}

const OP_ALIASES: Record<string, LayoutOp> = {
  moveup: "moveUp",
  move_up: "moveUp",
  up: "moveUp",
  movedown: "moveDown",
  move_down: "moveDown",
  down: "moveDown",
  movebefore: "moveBefore",
  move_before: "moveBefore",
  above: "moveBefore",
  moveafter: "moveAfter",
  move_after: "moveAfter",
  below: "moveAfter",
  hide: "hide",
  show: "show",
  duplicate: "duplicate",
  delete: "delete",
  remove: "delete",
};

export function normalizeLayoutOp(value: string): LayoutOp | null {
  const key = value.trim().toLowerCase().replace(/[\s-]/g, "_");
  return OP_ALIASES[key] ?? OP_ALIASES[key.replace(/_/g, "")] ?? null;
}

/** AI 가 준 JSON 계획을 실제 블록 id 로 해석한다. */
export function remoteToPlan(remote: RemotePlan, blocks: AnyBlock[]): CommandPlan {
  const plan: CommandPlan = { copyPatches: [], themePatch: null, stylePatches: [], layoutPatches: [], note: remote.note };

  for (const item of remote.copy ?? []) {
    const block = resolveBlockRef(blocks, item.block);
    if (block) plan.copyPatches.push({ blockId: block.id, data: item.data });
  }

  if (remote.theme) {
    const theme: ThemePatch = {};
    const primary = normalizeColor(remote.theme.primary);
    const accent = normalizeColor(remote.theme.accent);
    const background = normalizeColor(remote.theme.background);
    const text = normalizeColor(remote.theme.text);
    if (primary) theme.primary = primary;
    if (accent) theme.accent = accent;
    if (background) theme.background = background;
    if (text) theme.text = text;
    if (remote.theme.mood) theme.mood = remote.theme.mood;
    if (Object.keys(theme).length > 0) plan.themePatch = theme;
  }

  for (const item of remote.style ?? []) {
    const block = resolveBlockRef(blocks, item.block);
    if (!block) continue;
    const patch: StylePatch = { blockId: block.id };
    if (typeof item.fontScale === "number") patch.fontScale = item.fontScale;
    if (typeof item.paddingY === "number") patch.paddingY = item.paddingY;
    if (typeof item.imageRadius === "number") patch.imageRadius = item.imageRadius;
    if (item.align) patch.align = item.align;
    if (item.imageLayout) patch.imageLayout = item.imageLayout;
    const textColor = normalizeColor(item.textColor);
    const bgColor = normalizeColor(item.bgColor);
    const accentColor = normalizeColor(item.accentColor);
    if (textColor) patch.textColor = textColor;
    if (bgColor) patch.bgColor = bgColor;
    if (accentColor) patch.accentColor = accentColor;
    if (Object.keys(patch).length > 1) plan.stylePatches.push(patch);
  }

  for (const item of remote.layout ?? []) {
    const block = resolveBlockRef(blocks, item.block);
    if (!block) continue;
    const op = normalizeLayoutOp(item.op);
    if (!op) continue;
    const relative = item.relativeTo ? resolveBlockRef(blocks, item.relativeTo) : null;
    plan.layoutPatches.push({ blockId: block.id, op, relativeToBlockId: relative?.id ?? null });
  }

  return plan;
}

/* ───────────────────────────── 계획 적용 ───────────────────────────── */

export interface ApplyContext {
  blocks: AnyBlock[];
  palette: PaletteOverride | null;
  template: Template;
}

function cloneBlocks(blocks: AnyBlock[]): AnyBlock[] {
  return JSON.parse(JSON.stringify(blocks)) as AnyBlock[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function alignLabel(align: StyleAlign): string {
  return align === "center" ? "가운데" : align === "right" ? "오른쪽" : "왼쪽";
}

export function applyCommandPlan(context: ApplyContext, plan: CommandPlan): AppliedCommand {
  const blocks = cloneBlocks(context.blocks).sort((a, b) => a.orderIndex - b.orderIndex);
  const changes: CommandChange[] = [];
  const skipped: string[] = [];
  let palette: PaletteOverride | null = context.palette ? { ...context.palette } : null;

  /* 1) 문구 */
  for (const patch of plan.copyPatches) {
    const target = blocks.find((block) => block.id === patch.blockId);
    if (!target) {
      skipped.push("문구를 바꿀 섹션을 찾지 못했습니다.");
      continue;
    }
    const before = target.data as Record<string, unknown>;
    const merged = { ...before, ...patch.data };
    const after = sanitize(before, merged);
    const validated = validateBlockData(target.type, after);
    if (!validated.ok) {
      skipped.push(`${target.type} 문구 형식이 맞지 않아 건너뛰었습니다.`);
      continue;
    }
    if (JSON.stringify(before) === JSON.stringify(validated.data)) continue;
    target.data = validated.data as AnyBlock["data"];
    changes.push({
      kind: "copy",
      blockId: target.id,
      label: blockLabelOf(target),
      detail: "문구를 다듬었습니다.",
    });
  }

  /* 2) 전체 색감 */
  if (plan.themePatch) {
    const base = palette ?? context.template.palette;
    const next: PaletteOverride = {
      primary: normalizeColor(plan.themePatch.primary) ?? base.primary,
      accent: normalizeColor(plan.themePatch.accent) ?? base.accent,
      background: normalizeColor(plan.themePatch.background) ?? base.background,
      text: normalizeColor(plan.themePatch.text) ?? base.text,
      mood: plan.themePatch.mood ?? palette?.mood ?? "AI 명령 색감",
      ...(palette?.sourceName ? { sourceName: palette.sourceName } : {}),
    };
    const changed =
      !palette ||
      palette.primary !== next.primary ||
      palette.accent !== next.accent ||
      palette.background !== next.background ||
      palette.text !== next.text;
    if (changed) {
      palette = next;
      const dark = isDarkColor(next.background);
      blocks.forEach((block, index) => {
        block.style = {
          ...block.style,
          backgroundColor: dark ? next.background : index % 2 === 0 ? next.background : "#FFFFFF",
          textColor: dark ? next.text : next.text,
          accentColor: next.primary,
        };
      });
      changes.push({
        kind: "theme",
        blockId: null,
        label: "전체 색감",
        detail: `배경 ${next.background} · 포인트 ${next.accent} · 메인 ${next.primary}${next.mood ? ` · ${next.mood}` : ""}`,
      });
    }
  }

  /* 3) 섹션별 스타일 */
  for (const patch of plan.stylePatches) {
    const target = blocks.find((block) => block.id === patch.blockId);
    if (!target) {
      skipped.push("스타일을 바꿀 섹션을 찾지 못했습니다.");
      continue;
    }
    const before: BlockStyle = { ...target.style };
    const next: BlockStyle = { ...target.style };
    const parts: string[] = [];
    if (typeof patch.fontScale === "number") {
      next.fontScale = clamp(Number(patch.fontScale.toFixed(2)), 0.7, 1.5);
      if (next.fontScale !== before.fontScale) parts.push(`글자 ${next.fontScale}×`);
    }
    const textColor = normalizeColor(patch.textColor);
    if (textColor) {
      next.textColor = textColor;
      if (textColor !== before.textColor) parts.push(`글자색 ${textColor}`);
    }
    const bgColor = normalizeColor(patch.bgColor);
    if (bgColor) {
      next.backgroundColor = bgColor;
      if (bgColor !== before.backgroundColor) parts.push(`배경 ${bgColor}`);
    }
    const accentColor = normalizeColor(patch.accentColor);
    if (accentColor) {
      next.accentColor = accentColor;
      if (accentColor !== before.accentColor) parts.push(`포인트 ${accentColor}`);
    }
    if (patch.align) {
      next.align = patch.align;
      if (patch.align !== before.align) parts.push(`${alignLabel(patch.align)} 정렬`);
    }
    if (typeof patch.paddingY === "number") {
      next.paddingY = clamp(Math.round(patch.paddingY), 0, 160);
      if (next.paddingY !== before.paddingY) parts.push(`여백 ${next.paddingY}px`);
    }
    if (patch.imageLayout) {
      next.imageLayout = patch.imageLayout;
      if (patch.imageLayout !== before.imageLayout) parts.push(patch.imageLayout === "card" ? "사진 카드형" : "사진 전체폭");
    }
    if (typeof patch.imageRadius === "number") {
      next.imageRadius = clamp(Math.round(patch.imageRadius), 0, 48);
      if (next.imageRadius !== before.imageRadius) parts.push(`사진 둥글기 ${next.imageRadius}px`);
    }
    if (parts.length === 0) continue;
    target.style = next;
    changes.push({
      kind: "style",
      blockId: target.id,
      label: blockLabelOf(target),
      detail: parts.join(", "),
    });
  }

  /* 4) 배치 */
  let order = blocks.map((block) => block.id);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const removed = new Set<string>();
  for (const patch of plan.layoutPatches) {
    const target = byId.get(patch.blockId);
    if (!target || removed.has(target.id)) {
      skipped.push("배치를 바꿀 섹션을 찾지 못했습니다.");
      continue;
    }
    const label = blockLabelOf(target);
    const currentIndex = order.indexOf(target.id);
    const relative = patch.relativeToBlockId ? byId.get(patch.relativeToBlockId) : null;

    switch (patch.op) {
      case "moveUp": {
        if (currentIndex <= 0) break;
        [order[currentIndex - 1], order[currentIndex]] = [order[currentIndex], order[currentIndex - 1]];
        changes.push({ kind: "layout", blockId: target.id, label, detail: "한 칸 위로 이동" });
        break;
      }
      case "moveDown": {
        if (currentIndex < 0 || currentIndex >= order.length - 1) break;
        [order[currentIndex + 1], order[currentIndex]] = [order[currentIndex], order[currentIndex + 1]];
        changes.push({ kind: "layout", blockId: target.id, label, detail: "한 칸 아래로 이동" });
        break;
      }
      case "moveBefore":
      case "moveAfter": {
        if (!relative || relative.id === target.id) {
          skipped.push("기준 섹션이 없어 이동을 건너뛰었습니다.");
          break;
        }
        const without = order.filter((id) => id !== target.id);
        const baseIndex = without.indexOf(relative.id);
        if (baseIndex < 0) break;
        without.splice(patch.op === "moveBefore" ? baseIndex : baseIndex + 1, 0, target.id);
        order = without;
        changes.push({
          kind: "layout",
          blockId: target.id,
          label,
          detail: `${blockLabelOf(relative)} ${patch.op === "moveBefore" ? "위로" : "아래로"} 이동`,
        });
        break;
      }
      case "hide": {
        if (!target.visible) break;
        target.visible = false;
        changes.push({ kind: "layout", blockId: target.id, label, detail: "숨김" });
        break;
      }
      case "show": {
        if (target.visible) break;
        target.visible = true;
        changes.push({ kind: "layout", blockId: target.id, label, detail: "다시 표시" });
        break;
      }
      case "duplicate": {
        const index = order.indexOf(target.id);
        const copy = JSON.parse(JSON.stringify(target)) as AnyBlock;
        copy.id = randomUUID();
        copy.orderIndex = index + 1;
        byId.set(copy.id, copy);
        blocks.push(copy);
        order.splice(index + 1, 0, copy.id);
        changes.push({ kind: "layout", blockId: copy.id, label: `${label} 사본`, detail: "블록 복제" });
        break;
      }
      case "delete": {
        if (order.length <= 1) {
          skipped.push("마지막 블록은 삭제할 수 없습니다.");
          break;
        }
        removed.add(target.id);
        order = order.filter((id) => id !== target.id);
        changes.push({ kind: "layout", blockId: target.id, label, detail: "삭제" });
        break;
      }
    }
  }

  const ordered = order
    .map((id) => byId.get(id))
    .filter((block): block is AnyBlock => Boolean(block))
    .map((block, index) => ({ ...block, orderIndex: index }));
  const duplicates = blocks
    .filter((block) => !order.includes(block.id) && !removed.has(block.id))
    .map((block, index) => ({ ...block, orderIndex: ordered.length + index }));

  return { blocks: [...ordered, ...duplicates], palette, changes, skipped };
}

export function blockLabelOf(block: AnyBlock): string {
  const map: Record<string, string> = {
    hero: "표지",
    hook: "후킹·공감",
    points: "구매 포인트",
    gallery: "사진·화보",
    usage: "사용법",
    spec: "상품 정보",
    components: "구성품·주의",
    faq: "FAQ",
  };
  return map[block.type] ?? block.type;
}

/* ───────────────────────────── 로컬 규칙 파서 ───────────────────────────── */

const THEME_PRESETS: { test: RegExp; patch: ThemePatch }[] = [
  {
    test: /다크|어두운|시크|검정|블랙/,
    patch: { background: "#0F1420", text: "#F3F1EA", primary: "#1B2A4A", accent: "#C8A165", mood: "다크 네이비" },
  },
  {
    test: /아이보리|베이지|크림|따뜻한|웜/,
    patch: { background: "#F6F1E7", text: "#2A241C", primary: "#6B5842", accent: "#B08654", mood: "따뜻한 아이보리" },
  },
  {
    test: /파스텔|핑크|로즈/,
    patch: { background: "#FDF4F8", text: "#33232C", primary: "#6E5A78", accent: "#E39AB6", mood: "파스텔" },
  },
  {
    test: /민트|청량|쿨/,
    patch: { background: "#F2F8F5", text: "#1C2B26", primary: "#1F5B4E", accent: "#7FD1B9", mood: "민트" },
  },
  {
    test: /고대비|선명|쨍/,
    patch: { background: "#FFFFFF", text: "#0B0B0B", primary: "#000000", accent: "#E8452C", mood: "고대비" },
  },
  {
    test: /네이비|남색/,
    patch: { background: "#F4F6FB", text: "#141C2B", primary: "#1B2A4A", accent: "#C8A165", mood: "네이비" },
  },
];

function hasThemeIntent(instruction: string): boolean {
  const text = squash(instruction);
  if (/색|컬러|톤|테마|팔레트|무드|분위기|느낌/.test(text)) return true;
  return Object.keys(NAMED_COLORS).some((name) => text.includes(name.toLowerCase()));
}

function localTheme(instruction: string): ThemePatch | null {
  const text = squash(instruction);
  const gold = /골드|금색|럭셔리|고급/.test(text);
  const preset = THEME_PRESETS.find((entry) => entry.test.test(text));
  const hexes = (instruction.match(/#[0-9a-fA-F]{3,6}/g) ?? []).map((value) => normalizeColor(value)).filter(Boolean) as string[];

  if (!preset && hexes.length === 0 && !gold) return null;

  const patch: ThemePatch = { ...(preset?.patch ?? {}) };
  if (gold) patch.accent = "#C8A165";
  if (/네이비|남색/.test(text) && !preset) patch.primary = "#1B2A4A";
  if (hexes.length === 1) {
    if (/포인트|강조|액센트|accent/.test(text)) patch.accent = hexes[0];
    else patch.primary = hexes[0];
  } else if (hexes.length >= 2) {
    patch.primary = hexes[0];
    patch.accent = hexes[1];
    if (hexes[2]) patch.background = hexes[2];
    if (hexes[3]) patch.text = hexes[3];
  }
  if (!patch.background && patch.primary) {
    patch.background = isDarkColor(patch.primary) ? "#0F1420" : "#F6F3EC";
    patch.text = isDarkColor(patch.background) ? "#F5F3EE" : "#201D18";
  }
  patch.mood = patch.mood ?? "AI 명령 색감";
  return patch;
}

function hasCopyIntent(instruction: string): boolean {
  const text = squash(instruction);
  if (/문구|카피|문장|말투|표현|톤을|톤으로|어조/.test(text)) return true;
  if (/(짧게|짧고|간결하게|자극적으로|강렬하게|고급스럽게|친근하게|따뜻하게)/.test(text)) return true;
  return false;
}

function styleForBlock(instruction: string): Omit<StylePatch, "blockId"> | null {
  const text = squash(instruction);
  const patch: Omit<StylePatch, "blockId"> = {};
  let touched = false;

  if (/글자|글씨|폰트|제목|타이틀|크게|작게|키워|키우|줄여/.test(text)) {
    if (/아주크게|훨씬크게|더크게/.test(text)) {
      patch.fontScale = 1.4;
      touched = true;
    } else if (/크게|키워|키우/.test(text)) {
      patch.fontScale = 1.25;
      touched = true;
    } else if (/작게|줄여|줄이/.test(text)) {
      patch.fontScale = 0.85;
      touched = true;
    }
  }
  if (/정렬|배치/.test(text)) {
    if (/가운데|중앙|센터/.test(text)) {
      patch.align = "center";
      touched = true;
    } else if (/오른쪽|우측/.test(text)) {
      patch.align = "right";
      touched = true;
    } else if (/왼쪽|좌측/.test(text)) {
      patch.align = "left";
      touched = true;
    }
  }
  if (/여백|간격|패딩/.test(text)) {
    if (/넉넉|넓|키워|늘려|시원/.test(text)) {
      patch.paddingY = 80;
      touched = true;
    } else if (/좁|줄여|타이트|촘촘/.test(text)) {
      patch.paddingY = 24;
      touched = true;
    }
  }
  if (/사진|이미지/.test(text)) {
    if (/카드/.test(text)) {
      patch.imageLayout = "card";
      touched = true;
    } else if (/전체|꽉|풀|가득/.test(text)) {
      patch.imageLayout = "cover";
      touched = true;
    }
    if (/둥글/.test(text)) {
      patch.imageRadius = 24;
      touched = true;
    }
  }
  return touched ? patch : null;
}

/** 키가 없거나 AI 호출이 실패했을 때 쓰는 규칙 기반 파서 (비용 0원). */
export function localCommandPlan(instruction: string, blocks: AnyBlock[]): CommandPlan {
  const text = squash(instruction);
  const mentions = findBlockMentions(instruction);
  const visible = blocks.filter((block) => block.visible);
  const plan: CommandPlan = { copyPatches: [], themePatch: null, stylePatches: [], layoutPatches: [] };

  // 1) 전체 색감
  if (hasThemeIntent(instruction)) plan.themePatch = localTheme(instruction);

  // 2) 배치
  const moveBefore = text.indexOf("위로");
  const moveAfter = text.indexOf("아래로");
  const hideAt = Math.max(text.indexOf("숨겨"), text.indexOf("숨기"), text.indexOf("감춰"));
  const showAt = Math.max(text.indexOf("보이게"), text.indexOf("표시해"), text.indexOf("다시보이"));
  const top = text.indexOf("맨위");

  const beforeMove = mentions.filter((mention) => moveBefore >= 0 && mention.index < moveBefore);
  if (moveBefore >= 0) {
    if (beforeMove.length >= 2) {
      const relative = beforeMove[beforeMove.length - 1];
      const moving = beforeMove[beforeMove.length - 2];
      plan.layoutPatches.push({ blockId: relativeBlockId(blocks, moving.type), op: "moveBefore", relativeToBlockId: relativeBlockId(blocks, relative.type) });
    } else if (beforeMove.length === 1) {
      plan.layoutPatches.push({
        blockId: relativeBlockId(blocks, beforeMove[0].type),
        op: top >= 0 ? "moveBefore" : "moveUp",
        relativeToBlockId: top >= 0 ? blocks[0]?.id ?? null : null,
      });
    }
  } else if (moveAfter >= 0) {
    const beforeAfter = mentions.filter((mention) => mention.index < moveAfter);
    if (beforeAfter.length > 0) {
      const moving = beforeAfter[beforeAfter.length - 1];
      plan.layoutPatches.push({ blockId: relativeBlockId(blocks, moving.type), op: "moveDown" });
    }
  }
  if (hideAt >= 0) {
    const beforeHide = mentions.filter((mention) => mention.index < hideAt);
    const target = beforeHide.length > 0 ? beforeHide[beforeHide.length - 1].type : null;
    for (const block of target ? blocks.filter((item) => item.type === target) : []) {
      plan.layoutPatches.push({ blockId: block.id, op: "hide" });
    }
  }
  if (showAt >= 0) {
    const beforeShow = mentions.filter((mention) => mention.index < showAt);
    const target = beforeShow.length > 0 ? beforeShow[beforeShow.length - 1].type : null;
    for (const block of target ? blocks.filter((item) => item.type === target) : []) {
      plan.layoutPatches.push({ blockId: block.id, op: "show" });
    }
  }

  // 3) 스타일
  const style = styleForBlock(instruction);
  if (style) {
    const targets = mentions.length > 0
      ? blocks.filter((block) => mentions.some((mention) => mention.type === block.type))
      : /전체|모두/.test(text)
        ? blocks
        : blocks.filter((block) => block.type === "hook" || block.type === "points");
    for (const block of targets) plan.stylePatches.push({ blockId: block.id, ...style });
  }

  // 4) 문구
  if (hasCopyIntent(instruction)) {
    const targets = mentions.length > 0
      ? blocks.filter((block) => mentions.some((mention) => mention.type === block.type))
      : visible;
    for (const block of targets) {
      const after = localEdit(block, instruction);
      if (JSON.stringify(after) !== JSON.stringify(block.data)) plan.copyPatches.push({ blockId: block.id, data: after });
    }
  }

  return plan;
}

function relativeBlockId(blocks: AnyBlock[], type: BlockType): string {
  return blocks.find((block) => block.type === type)?.id ?? "";
}

/* ───────────────────────── 템플릿(디자인) 전체 교체 ───────────────────────── */

export type TemplateId = "living" | "fashion" | "digital";

export interface TemplateSuggestion {
  id: TemplateId;
  name: string;
  description: string;
}

/** "다른 템플릿으로 바꿔줘" 처럼 페이지 전체 디자인을 갈아엎으라는 명령인지 */
export function hasTemplateIntent(instruction: string): boolean {
  const text = squash(instruction);
  if (/(템플릿|디자인|스킨|레이아웃)/.test(text) && /(바꿔|바꾸|변경|교체|다른|새로|적용|해줘|해달)/.test(text)) return true;
  return /(전체|페이지)\S*(분위기|스타일)\S*(바꿔|변경|교체)/.test(text);
}

/** 명령에서 템플릿을 고른다. 무엇을 원하는지 모르면 null (후보를 제안한다). */
export function matchTemplateId(instruction: string): TemplateId | null {
  const text = squash(instruction);
  if (/(패션|가방|의류|잡화|럭셔리|감성|매거진|고급|브랜드)/.test(text)) return "fashion";
  if (/(디지털|테크|전자|기기|it|스펙)/.test(text)) return "digital";
  if (/(생활|리빙|주방|욕실|홈|차분|심플|깔끔|미니멀|아이보리)/.test(text)) return "living";
  return null;
}

export function templateSuggestions(): TemplateSuggestion[] {
  return TEMPLATES.map((template) => ({ id: template.id as TemplateId, name: template.name, description: template.description }));
}

/**
 * 템플릿 프리셋으로 페이지 전체를 갈아 끼운다.
 * 색감·여백·서체 위계(style)와 섹션 순서(blockOrder)를 한 번에 바꾸고, 되돌리기 스냅샷은 호출부가 저장한다.
 */
export function applyTemplateSwitch(context: ApplyContext, templateId: TemplateId): AppliedCommand & { templateId: TemplateId } {
  const template = getTemplate(templateId);
  const changes: CommandChange[] = [];
  const current = [...context.blocks].sort((a, b) => a.orderIndex - b.orderIndex);
  const banners = current.filter((block) => block.type === "banner");
  const content = current.filter((block) => block.type !== "banner");

  const beforeOrder = content.map((block) => block.type).join(">");
  const ordered: AnyBlock[] = [];
  for (const type of template.blockOrder) {
    for (const block of content.filter((item) => item.type === type)) ordered.push(block);
  }
  for (const block of content) if (!ordered.includes(block)) ordered.push(block);
  const afterOrder = ordered.map((block) => block.type).join(">");

  const blocks = [...ordered, ...banners].map((block, index) => {
    if (block.type === "banner") return block;
    return { ...block, orderIndex: index, style: defaultStyle(template, index) };
  });

  if (beforeOrder !== afterOrder) {
    changes.push({ kind: "layout", blockId: null, label: "섹션 순서", detail: `${template.name} 구성으로 다시 배열했습니다.` });
  }
  changes.push({
    kind: "theme",
    blockId: null,
    label: "디자인 템플릿",
    detail: `${template.name} · 배경 ${template.palette.background} · 포인트 ${template.palette.accent} · 여백·서체 위계 교체`,
  });
  for (const block of blocks) {
    if (block.type === "banner") continue;
    changes.push({ kind: "style", blockId: block.id, label: blockLabelOf(block), detail: `${template.name} 스타일 적용` });
  }

  return {
    blocks,
    palette: { ...template.palette, mood: `${template.name} 템플릿` },
    changes,
    skipped: [],
    templateId,
  };
}

/* ───────────────────────────── 요약 문구 ───────────────────────────── */

export function describeChanges(changes: CommandChange[]): string[] {
  return changes.map((change) => {
    if (change.kind === "theme") return `전체 색상: ${change.detail}`;
    if (change.kind === "layout") return `배치: ${change.label} ${change.detail}`;
    if (change.kind === "style") return `${change.label}: ${change.detail}`;
    return `${change.label}: ${change.detail}`;
  });
}

export function messageFor(changes: CommandChange[], skipped: string[]): string {
  if (changes.length === 0) {
    return "바꿀 부분을 찾지 못했습니다. 예: “전체 색감을 다크 네이비와 골드로”, “사용법을 스펙표 위로”, “후킹 제목 크게 가운데 정렬”";
  }
  const labels = [...new Set(changes.filter((change) => change.kind === "copy").map((change) => change.label))];
  const lines = describeChanges(changes);
  const base = labels.length > 0 && changes.every((change) => change.kind === "copy")
    ? `${labels.join(", ")} ${labels.length}개 섹션의 문구를 고쳤습니다.`
    : `명령 ${changes.length}가지( ${lines.slice(0, 4).join(" · ")}${lines.length > 4 ? " …" : ""} )를 실행했습니다.`;
  const tail = labels.length > 0 && changes.some((change) => change.kind !== "copy") ? " 문구도 함께 고쳤습니다." : "";
  const skippedText = skipped.length > 0 ? ` (건너뜀: ${skipped[0]})` : "";
  return `${base}${tail}${skippedText} 마음에 들지 않으면 되돌리기로 한 번에 복구할 수 있습니다.`;
}
