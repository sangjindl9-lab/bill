import { reserveTextCall } from "@/lib/ai/textGate";
import { randomUUID } from "node:crypto";
import { config, hasVisionProvider } from "@/lib/config";
import { geminiText, openaiChat, withProviderChain } from "@/lib/ai/providers";
import type { AnyBlock, Fact, Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { HttpError } from "@/lib/security/errors";

/**
 * "말로 고치는 수정" — 자연어 지시로 선택한 섹션(또는 전체)의 문구를 고친다.
 * - 외부 키가 있으면 Gemini(gemini-3.5-flash-lite) → OpenAI(gpt-4o-mini) 순으로 시도한다.
 * - 키가 없거나 호출이 실패하면 로컬 문장 편집기로 같은 요청을 처리한다. (비용 0원)
 * - 수치·단위(500mL, 300g, 39,000원 …)는 원문 그대로 둔다. 바꾸면 그 필드는 저장하지 않는다.
 */

export interface ChatChange {
  blockId: string;
  type: string;
  label: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface ChatEditResult {
  message: string;
  changes: ChatChange[];
  provider: string;
  model: string;
  costKrw: number;
}

const COPY_KEYS: Record<string, string[]> = {
  hero: ["heading", "subheading", "badge"],
  hook: ["eyebrow", "title", "body", "bullets", "detailTitle", "detailBody"],
  points: ["title", "items"],
  gallery: ["title", "items"],
  usage: ["title", "steps", "note"],
  spec: ["title"],
  components: ["title", "items", "cautions"],
  faq: ["title", "items", "shipping", "exchange"],
};

const ITEM_KEYS = new Set(["title", "body", "tag", "caption", "q", "a", "label", "value"]);

function numericTokens(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?\s?(?:ml|mL|g|kg|mm|cm|m|px|%|개|매|장|입|정|시간|분|초|원)?/g) ?? [];
}

function hasSameNumbers(before: string, after: string): boolean {
  const beforeTokens = numericTokens(before).map((token) => token.replace(/\s/g, ""));
  if (beforeTokens.length === 0) return true;
  const afterTokens = new Set(numericTokens(after).map((token) => token.replace(/\s/g, "")));
  return beforeTokens.every((token) => afterTokens.has(token));
}

function firstSentence(text: string): string {
  let cut = text.split(/(?<=[.!?])\s|(?<=다)\s/)[0] ?? text;
  cut = cut.split(/[,·]/)[0];
  if (cut.length > 24) cut = `${cut.slice(0, 22).trim()}…`;
  return cut.trim();
}

const PREMIUM: [RegExp, string][] = [
  [/좋은/g, "품격 있는"],
  [/편한/g, "편안한"],
  [/깔끔한/g, "정돈된"],
  [/예쁜/g, "우아한"],
  [/많이/g, "넉넉히"],
  [/고급/g, "프리미엄"],
];

const FRIENDLY: [RegExp, string][] = [
  [/고급스러운/g, "부드러운"],
  [/프리미엄/g, "매일 쓰는"],
  [/완벽한/g, "든든한"],
];

function transform(text: string, instruction: string): string {
  const source = text.trim();
  if (!source) return text;
  const asks = instruction.replace(/\s/g, "");
  let next = source;

  if (/짧|줄여|간결|한줄|한줄로/.test(asks)) next = firstSentence(source);
  else if (/강렬|자극|임팩트|세게|눈에띄|후킹/.test(asks)) next = /[!]/.test(source) ? source : `${source}!`;
  else if (/고급|프리미엄|럭셔리|우아/.test(asks)) {
    for (const [pattern, replacement] of PREMIUM) next = next.replace(pattern, replacement);
    if (next === source) next = `품격 있는 ${source}`;
  } else if (/친근|따뜻|다정|편안/.test(asks)) {
    for (const [pattern, replacement] of FRIENDLY) next = next.replace(pattern, replacement);
    if (next === source) next = `${source} 매일 곁에 두세요.`;
  } else if (/전문|신뢰|믿음|정보/.test(asks)) {
    if (next === source) next = `${source} — 확인된 정보만 담았습니다.`;
  } else if (/바꿔|수정|다시|새로/.test(asks)) {
    next = `${source.replace(/[.!?]+$/, "")} — ${instruction.slice(0, 24)}`.trim();
  }

  if (next === source) next = `${source} (${instruction.slice(0, 16)})`.trim();
  return hasSameNumbers(source, next) ? next : source;
}

function mapItem(values: unknown, instruction: string): unknown {
  if (typeof values === "string") return transform(values, instruction);
  if (Array.isArray(values)) return values.map((value) => mapItem(value, instruction));
  if (values && typeof values === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      result[key] = ITEM_KEYS.has(key) ? mapItem(value, instruction) : value;
    }
    return result;
  }
  return values;
}

export function localEdit(block: AnyBlock, instruction: string): Record<string, unknown> {
  const keys = COPY_KEYS[block.type] ?? [];
  const data = JSON.parse(JSON.stringify(block.data)) as Record<string, unknown>;
  for (const key of keys) {
    if (!(key in data)) continue;
    const value = data[key];
    if (key === "items") data[key] = mapItem(value, instruction);
    else if (typeof value === "string") data[key] = transform(value, instruction);
  }
  return data;
}

function summaryOf(changes: ChatChange[]): string {
  if (changes.length === 0) return "바꿀 문구를 찾지 못했습니다. 다른 표현으로 다시 요청해 주세요.";
  const labels = changes.map((change) => change.label).join(", ");
  return `${labels} ${changes.length}개 섹션의 문구를 고쳤습니다. 마음에 들지 않으면 되돌리기로 바로 복구할 수 있습니다.`;
}

const SYSTEM = [
  "너는 한국 쇼핑몰 상세페이지의 문장 편집자다.",
  "사용자의 자연어 지시에 따라 지정된 블록의 카피만 고친다.",
  "규칙:",
  "1) 숫자·단위·인증·효능·배송조건을 새로 만들거나 바꾸지 않는다.",
  "2) 블록 구조(키)는 그대로 두고 문구만 바꾼다.",
  "3) 결과는 설명 없이 JSON 하나로만 답한다: {\"blocks\":[{\"id\":\"...\",\"data\":{...}}]}",
].join("\n");

function parseBlocks(text: string): { id: string; data: Record<string, unknown> }[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI 응답을 읽지 못했습니다.");
  const parsed = JSON.parse(text.slice(start, end + 1)) as { blocks?: { id?: string; data?: Record<string, unknown> }[] };
  if (!Array.isArray(parsed.blocks)) throw new Error("AI 응답에 blocks 가 없습니다.");
  return parsed.blocks
    .filter((item) => typeof item.id === "string" && item.data && typeof item.data === "object")
    .map((item) => ({ id: item.id as string, data: item.data as Record<string, unknown> }));
}

async function remoteEdit(
  blocks: AnyBlock[],
  instruction: string,
  facts: Fact[],
): Promise<{ edits: { id: string; data: Record<string, unknown> }[]; provider: string; model: string }> {
  const approved = facts.filter((fact) => fact.status === "approved").map((fact) => `${fact.label}: ${fact.value}${fact.unit ? ` ${fact.unit}` : ""}`);
  const payload = {
    instruction,
    approvedFacts: approved,
    blocks: blocks.map((block) => ({ id: block.id, type: block.type, data: block.data })),
  };

  const chain = await withProviderChain<{ id: string; data: Record<string, unknown> }[]>(async (provider) => {
    const user = JSON.stringify(payload);
    let text: string;
    if (provider === "gemini") {
      text = await geminiText({
        model: config.geminiTextModel,
        system: SYSTEM,
        parts: [{ text: user }],
        temperature: 0.5,
        json: true,
        timeoutMs: 30_000,
      });
      return { value: parseBlocks(text), model: config.geminiTextModel };
    }
    text = await openaiChat({
      model: config.openaiTextModel,
      system: SYSTEM,
      parts: [{ type: "text", text: user }],
      temperature: 0.5,
      json: true,
      timeoutMs: 30_000,
    });
    return { value: parseBlocks(text), model: config.openaiTextModel };
  });

  return { edits: chain.value, provider: chain.provider, model: chain.model };
}

export async function runChatEdit(
  repos: Repositories,
  project: Project,
  blocks: AnyBlock[],
  facts: Fact[],
  instruction: string,
  targetBlockId: string | null,
): Promise<ChatEditResult> {
  const clean = instruction.trim();
  if (clean.length < 2) throw new HttpError(422, "어떻게 고칠지 한 줄로 적어 주세요.", "instruction_empty");

  const targets = targetBlockId ? blocks.filter((block) => block.id === targetBlockId) : blocks.filter((block) => block.visible);
  if (targets.length === 0) throw new HttpError(404, "수정할 섹션을 찾지 못했습니다.", "block_not_found");

  let remote: { edits: { id: string; data: Record<string, unknown> }[]; provider: string; model: string } | null = null;
  const ticket = hasVisionProvider() ? reserveTextCall(repos, project, "ai-chat") : null;
  if (ticket) {
    try {
      remote = await remoteEdit(targets, clean, facts);
      ticket.succeed();
    } catch (error) {
      ticket.fail(error instanceof Error ? error.message : "AI 수정 호출 실패");
      remote = null;
    }
  }

  const changes: ChatChange[] = [];
  for (const block of targets) {
    const proposed = remote?.edits.find((edit) => edit.id === block.id)?.data ?? localEdit(block, clean);
    // 구조가 깨진 응답은 버린다.
    const before = block.data as Record<string, unknown>;
    const after = sanitize(before, proposed);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    changes.push({ blockId: block.id, type: block.type, label: labelOfBlock(block.type), before, after });
  }

  for (const change of changes) {
    repos.blocks.update(project.id, change.blockId, { data: change.after as AnyBlock["data"] });
  }

  return {
    message: summaryOf(changes),
    changes,
    provider: remote ? `chain_${remote.provider}` : "local_copy_editor",
    model: remote?.model ?? "local",
    costKrw: remote ? 0 : 0,
  };
}

/** 원래 키 구조를 유지하고, 문자열 값만 받아들인다. */
export function sanitize(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = JSON.parse(JSON.stringify(before));
  for (const [key, value] of Object.entries(after)) {
    if (!(key in result)) continue;
    const original = result[key];
    if (typeof original === "string" && typeof value === "string") {
      if (hasSameNumbers(original, value)) result[key] = value;
    } else if (Array.isArray(original) && Array.isArray(value)) {
      result[key] = sanitizeList(original, value);
    }
  }
  return result;
}

function sanitizeList(original: unknown[], next: unknown[]): unknown[] {
  return original.map((item, index) => {
    const candidate = next[index];
    if (typeof item === "string" && typeof candidate === "string") {
      return hasSameNumbers(item, candidate) ? candidate : item;
    }
    if (item && typeof item === "object" && candidate && typeof candidate === "object") {
      return sanitize(item as Record<string, unknown>, candidate as Record<string, unknown>);
    }
    return item;
  });
}

export function labelOfBlock(type: string): string {
  const map: Record<string, string> = {
    hero: "표지",
    hook: "후킹·공감",
    points: "핵심 특장점",
    gallery: "화보",
    usage: "사용법",
    spec: "상품 정보",
    components: "구성품·주의",
    faq: "FAQ",
  };
  return map[type] ?? type;
}

export function newChatKey(): string {
  return `chat-${randomUUID()}`;
}
