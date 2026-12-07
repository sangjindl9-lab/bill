import { randomUUID } from "node:crypto";
import {
  LOCALE_LABEL,
  type Locale,
  type Localization,
  type NumberLockViolation,
  type UnitConversion,
} from "@/lib/domain/phase23";
import { BLOCK_DATA_SCHEMAS, type AnyBlock, type Fact, type Project } from "@/lib/domain/types";
import type { Repositories } from "@/lib/repositories";
import { badRequest, conflict, notFound } from "@/lib/security/errors";
import { getTranslationProvider, NUMBER_UNIT_PATTERN, numericTokens, translateText } from "./provider";

type TargetLocale = Exclude<Locale, "ko">;

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, mapStrings(item, fn)]));
  }
  return value;
}

export function translateBlocks(blocks: AnyBlock[], locale: TargetLocale): AnyBlock[] {
  return blocks.map(
    (block) =>
      ({
        ...block,
        data: mapStrings(block.data, (text) => translateText(text, locale)) as AnyBlock["data"],
      }) as AnyBlock,
  );
}

export function translateFacts(facts: Fact[], locale: TargetLocale): Fact[] {
  return facts.map((fact) => ({
    ...fact,
    label: translateText(fact.label, locale),
    value: translateText(fact.value, locale),
  }));
}

/** 수치·단위가 번역 과정에서 바뀌지 않았는지 대조한다. */
export function findNumberLockViolations(
  source: AnyBlock[],
  translated: AnyBlock[],
): NumberLockViolation[] {
  const violations: NumberLockViolation[] = [];
  const byId = new Map(translated.map((block) => [block.id, block]));
  for (const block of source) {
    const other = byId.get(block.id);
    if (!other) continue;
    const before = numericTokens(JSON.stringify(block.data));
    const after = numericTokens(JSON.stringify(other.data));
    const pool = [...after];
    const missing: string[] = [];
    for (const token of before) {
      const index = pool.indexOf(token);
      if (index >= 0) pool.splice(index, 1);
      else missing.push(token);
    }
    if (missing.length > 0) {
      violations.push({ blockId: block.id, blockType: block.type, missing });
    }
  }
  return violations;
}

const CONVERSIONS: { pattern: RegExp; convert: (value: number) => string }[] = [
  { pattern: /\d+(?:[.,]\d+)?\s*mL/gi, convert: (value) => `${(value / 29.5735).toFixed(1)} fl oz` },
  { pattern: /\d+(?:[.,]\d+)?\s*L\b/g, convert: (value) => `${(value * 33.814).toFixed(1)} fl oz` },
  { pattern: /\d+(?:[.,]\d+)?\s*kg/g, convert: (value) => `${(value * 2.20462).toFixed(2)} lb` },
  { pattern: /\d+(?:[.,]\d+)?\s*g/g, convert: (value) => `${(value * 0.035274).toFixed(2)} oz` },
  { pattern: /\d+(?:[.,]\d+)?\s*cm/g, convert: (value) => `${(value / 2.54).toFixed(2)} in` },
  { pattern: /\d+(?:[.,]\d+)?\s*mm/g, convert: (value) => `${(value / 25.4).toFixed(3)} in` },
];

/**
 * 단위 변환 후보(원문 · 변환값)를 만든다. 자동으로 반영하지 않고 사용자가 승인해야 출력에 들어간다.
 * 일본어(ja)는 미터법을 쓰므로 변환 후보를 만들지 않는다.
 */
export function detectUnitConversions(blocks: AnyBlock[], locale: TargetLocale): UnitConversion[] {
  if (locale !== "en") return [];
  const conversions: UnitConversion[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const walk = (value: unknown) => {
      if (typeof value === "string") {
        for (const { pattern, convert } of CONVERSIONS) {
          pattern.lastIndex = 0;
          for (const match of value.matchAll(pattern)) {
            const original = match[0].trim();
            const key = `${block.id}|${original}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const amount = Number(original.replace(/[^0-9.,]/g, "").replace(",", "."));
            if (!Number.isFinite(amount)) continue;
            const unit = original.replace(/[\d.,\s]/g, "");
            const convertedValue = convert(amount);
            if (convertedValue.startsWith(original)) continue;
            conversions.push({
              id: randomUUID(),
              original,
              converted: `${original.includes(" ") ? original : original.replace(/^([\d.,]+)(.*)$/, "$1 $2")} (${convertedValue})`,
              approved: false,
              blockId: block.id,
            });
          }
        }
        return;
      }
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") Object.values(value as Record<string, unknown>).forEach(walk);
    };
    walk(block.data);
  }
  return conversions;
}

export function applyApprovedConversions(blocks: AnyBlock[], conversions: UnitConversion[]): AnyBlock[] {
  const approved = conversions.filter((conversion) => conversion.approved);
  if (approved.length === 0) return blocks;

  return blocks.map((block) => {
    const forBlock = approved.filter((conversion) => conversion.blockId === block.id || conversion.blockId === null);
    if (forBlock.length === 0) return block;
    let data = block.data;
    for (const conversion of forBlock) {
      data = mapStrings(data, (text) =>
        text.split(conversion.original).join(conversion.converted),
      ) as AnyBlock["data"];
    }
    return { ...block, data } as AnyBlock;
  });
}

export function applyApprovedConversionsToFacts(facts: Fact[], conversions: UnitConversion[]): Fact[] {
  const approved = conversions.filter((conversion) => conversion.approved);
  if (approved.length === 0) return facts;
  return facts.map((fact) => {
    let value = fact.value;
    for (const conversion of approved) {
      value = value.split(conversion.original).join(conversion.converted);
    }
    return { ...fact, value };
  });
}

export function localizationSummary(localization: Localization) {
  return {
    locale: localization.locale,
    label: LOCALE_LABEL[localization.locale],
    status: localization.status,
    title: localization.title,
    provider: localization.provider,
    conversions: localization.conversions,
    pendingConversions: localization.conversions.filter((conversion) => !conversion.approved).length,
    numberLocks: [...new Set(localization.blocks.flatMap((block) => numericTokens(JSON.stringify(block.data))))].slice(0, 40),
    updatedAt: localization.updatedAt,
  };
}

export async function createLocalization(
  repos: Repositories,
  project: Project,
  locale: TargetLocale,
  providerId?: string,
): Promise<Localization> {
  const provider = getTranslationProvider(providerId);
  const blocks = repos.blocks.list(project.id);
  const facts = repos.facts.list(project.id);
  if (blocks.length === 0) throw badRequest("먼저 한국어 블록을 만든 뒤 다국어 버전을 만들 수 있습니다.");

  const translateTree = async (value: unknown): Promise<unknown> => {
    if (typeof value === "string") return (await provider.translate([value], locale))[0] ?? value;
    if (Array.isArray(value)) return Promise.all(value.map(translateTree));
    if (value && typeof value === "object") {
      const entries = await Promise.all(
        Object.entries(value as Record<string, unknown>).map(async ([key, item]) => [key, await translateTree(item)] as const),
      );
      return Object.fromEntries(entries);
    }
    return value;
  };

  let localizedBlocks: AnyBlock[];
  let localizedFacts: Fact[];
  let localizedTitle: string;
  try {
    localizedTitle = (await provider.translate([project.title], locale))[0] ?? project.title;
    localizedBlocks = (await Promise.all(
      blocks.map(async (block) => ({ ...block, data: (await translateTree(block.data)) as AnyBlock["data"] })),
    )) as AnyBlock[];
    const factTexts = await provider.translate(
      facts.flatMap((fact) => [fact.label, fact.value]),
      locale,
    );
    localizedFacts = facts.map((fact, index) => ({
      ...fact,
      label: factTexts[index * 2] ?? translateText(fact.label, locale),
      value: factTexts[index * 2 + 1] ?? translateText(fact.value, locale),
    }));
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "번역하지 못했습니다.", "translate_failed");
  }

  const violations = findNumberLockViolations(blocks, localizedBlocks);
  if (violations.length > 0) {
    throw conflict(
      `수치·단위가 바뀐 블록이 있어 다국어 버전을 만들지 않았습니다: ${violations
        .map((violation) => violation.missing.join(", "))
        .join(" / ")}`,
      "number_lock_violation",
    );
  }

  const timestamp = new Date().toISOString();
  const existing = repos.localizations.get(project.id, locale);
  const localization: Localization = {
    id: existing?.id ?? randomUUID(),
    projectId: project.id,
    locale,
    status: "draft",
    title: localizedTitle || translateText(project.title, locale),
    blocks: localizedBlocks,
    facts: localizedFacts,
    conversions: detectUnitConversions(localizedBlocks, locale),
    provider: provider.id,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  repos.localizations.upsert(localization);
  return localization;
}

export function updateLocalization(
  repos: Repositories,
  project: Project,
  locale: TargetLocale,
  input: { blocks?: unknown[]; approve?: boolean },
): Localization {
  const localization = repos.localizations.get(project.id, locale);
  if (!localization) throw notFound("다국어 버전을 찾지 못했습니다.");

  if (input.approve) {
    if (localization.status === "draft") {
      throw conflict("검수를 요청한 뒤 승인할 수 있습니다.");
    }
    repos.localizations.update(project.id, locale, { status: "approved" });
    return repos.localizations.get(project.id, locale)!;
  }

  if (!input.blocks) throw badRequest("수정할 블록이 없습니다.");
  if (input.blocks.length !== localization.blocks.length) {
    throw badRequest("블록 수를 바꿀 수 없습니다. 블록 편집은 한국어 원본에서 먼저 하세요.");
  }

  const source = repos.blocks.list(project.id);
  const sourceById = new Map(source.map((block) => [block.id, block]));
  const nextBlocks: AnyBlock[] = [];

  for (const raw of input.blocks) {
    const candidate = raw as Partial<AnyBlock>;
    const original = localization.blocks.find((block) => block.id === candidate.id);
    const sourceBlock = original ? sourceById.get(original.id) : undefined;
    if (!original || !sourceBlock) throw badRequest("번역본에 없는 블록입니다.");
    const schema = BLOCK_DATA_SCHEMAS[original.type];
    const parsed = schema.safeParse(candidate.data ?? original.data);
    if (!parsed.success) {
      throw badRequest(`${original.type} 블록 데이터 형식이 올바르지 않습니다: ${parsed.error.issues[0]?.message ?? ""}`);
    }
    nextBlocks.push({ ...original, data: parsed.data as AnyBlock["data"] } as AnyBlock);
  }

  const violations = findNumberLockViolations(source, nextBlocks);
  if (violations.length > 0) {
    throw conflict(
      `수치·단위는 번역본에서 바꿀 수 없습니다. 원문에 있는 값이 빠졌습니다: ${violations
        .map((violation) => violation.missing.join(", "))
        .join(" / ")}`,
      "number_lock_violation",
    );
  }

  repos.localizations.update(project.id, locale, {
    blocks: nextBlocks,
    status: localization.status === "approved" ? "needs_review" : localization.status,
  });
  return repos.localizations.get(project.id, locale)!;
}

export function setLocalizationStatus(
  repos: Repositories,
  project: Project,
  locale: TargetLocale,
  action: "submit" | "approve",
): Localization {
  const localization = repos.localizations.get(project.id, locale);
  if (!localization) throw notFound("다국어 버전을 찾지 못했습니다.");
  if (action === "submit") {
    repos.localizations.update(project.id, locale, { status: "needs_review" });
  } else {
    if (localization.status !== "needs_review") throw conflict("검수 요청 상태에서만 승인할 수 있습니다.");
    repos.localizations.update(project.id, locale, { status: "approved" });
  }
  return repos.localizations.get(project.id, locale)!;
}

export function approveConversion(
  repos: Repositories,
  project: Project,
  locale: TargetLocale,
  conversionId: string,
  approved: boolean,
): Localization {
  const localization = repos.localizations.get(project.id, locale);
  if (!localization) throw notFound("다국어 버전을 찾지 못했습니다.");
  const conversions = localization.conversions.map((conversion) =>
    conversion.id === conversionId ? { ...conversion, approved } : conversion,
  );
  if (!conversions.some((conversion) => conversion.id === conversionId)) {
    throw notFound("단위 변환 후보를 찾지 못했습니다.");
  }
  repos.localizations.update(project.id, locale, { conversions });
  return repos.localizations.get(project.id, locale)!;
}

export function assertLocalizationReady(localization: Localization, sale: boolean): void {
  if (!sale) return;
  if (localization.status !== "approved") {
    throw conflict("판매용 다국어 출력은 번역본 검수 승인 후에만 만들 수 있습니다.", "localization_not_approved");
  }
}

export { NUMBER_UNIT_PATTERN };
