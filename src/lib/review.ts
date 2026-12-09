import { findPlaceholders, findUnexplainedClaims, REQUIRED_FACT_KINDS, definitionFor } from "@/lib/domain/facts";
import { blockPlainText } from "@/lib/domain/blocks";
import { BLOCK_LABEL, FACT_SOURCE_LABEL } from "@/lib/domain/types";
import type {
  AnyBlock,
  BrandKit,
  Fact,
  Photo,
  Project,
  ReviewIssue,
  ReviewResult,
} from "@/lib/domain/types";
import { PHOTO_ROLE_LABEL } from "@/lib/domain/types";

export function computeReview(
  project: Project,
  blocks: AnyBlock[],
  facts: Fact[],
  photos: Photo[],
  brandKit: BrandKit | null,
): ReviewResult {
  const issues: ReviewIssue[] = [];
  const approved = facts.filter((fact) => fact.status === "approved");

  // 1) 필수 정보
  for (const kind of REQUIRED_FACT_KINDS) {
    if (!approved.some((fact) => fact.kind === kind)) {
      const definition = definitionFor(kind);
      issues.push({
        key: `missing:${kind}`,
        severity: "block",
        code: "missing_required_fact",
        message: `${definition?.label ?? kind} 값이 승인되지 않았습니다. 판매용 출력에 필요합니다.`,
        targetTab: "facts",
      });
    }
  }

  // 2) 사실 충돌
  for (const fact of facts) {
    if (fact.status === "conflict") {
      issues.push({
        key: `conflict:${fact.id}`,
        severity: "block",
        code: "fact_conflict",
        message: `${fact.label}: 기존 승인값(${fact.value})과 다른 값(${fact.conflictValue ?? "제안"})이 있습니다. 비교 후 하나를 승인해 주세요.`,
        factId: fact.id,
        targetTab: "facts",
      });
    }
  }

  // 2-1) 같은 항목에 서로 다른 값이 2개 이상 (예: 사진 속 모델명이 여러 개)
  const activeFacts = facts.filter((fact) => fact.status !== "rejected");
  const byKind = new Map<string, Fact[]>();
  for (const fact of activeFacts) {
    const list = byKind.get(fact.kind) ?? [];
    list.push(fact);
    byKind.set(fact.kind, list);
  }
  for (const [kind, list] of byKind) {
    if (list.length < 2) continue;
    const values = Array.from(new Set(list.map((fact) => fact.value.trim()).filter(Boolean)));
    if (values.length < 2) continue;
    // 이미 충돌 상태로 보고된 항목이면 중복해서 세지 않는다.
    if (list.some((fact) => fact.status === "conflict")) continue;
    const label = definitionFor(kind as Fact["kind"])?.label ?? list[0].label;
    issues.push({
      key: `collision:${kind}`,
      severity: "block",
      code: "fact_conflict",
      message: `${label} 값이 서로 다릅니다 — 사진 속 글자(OCR): ${values.join(" / ")} · 하나를 승인하고 나머지는 사용 안 함으로 정리해 주세요.`,
      factId: list[0].id,
      targetTab: "facts",
    });
  }

  // 2-2) 승인 전 후보는 참고로 알려 준다 (페이지에는 쓰이지 않음)
  for (const fact of facts) {
    if (fact.status !== "unverified") continue;
    if (fact.source !== "ocr" && fact.source !== "ai_suggestion") continue;
    issues.push({
      key: `candidate:${fact.id}`,
      severity: "warn",
      code: "candidate_fact",
      message: `${fact.label} 후보 확인 필요 — ${FACT_SOURCE_LABEL[fact.source]}: ${fact.value} · 승인하기 전에는 페이지에 쓰이지 않습니다.`,
      factId: fact.id,
      targetTab: "facts",
    });
  }

  // 3) 사진
  if (photos.length === 0) {
    issues.push({
      key: "photo:none",
      severity: "block",
      code: "missing_photo",
      message: "상품 사진이 없습니다. 사진 1~2장을 올려 주세요.",
      targetTab: "photos",
    });
  }
  for (const photo of photos) {
    for (const warning of photo.warnings) {
      issues.push({
        key: `photo:${photo.id}:${warning.code}`,
        severity: "warn",
        code: "photo_quality",
        message: `${photo.originalName}(${PHOTO_ROLE_LABEL[photo.role]}): ${warning.message}`,
        photoId: photo.id,
        targetTab: "photos",
      });
    }
  }

  const factById = new Map(facts.map((fact) => [fact.id, fact]));

  for (const block of blocks) {
    if (!block.visible) continue;
    const text = blockPlainText(block);

    // 4) 승인되지 않은 사실 사용
    for (const factId of block.factRefs) {
      const fact = factById.get(factId);
      if (fact && fact.status !== "approved") {
        issues.push({
          key: `unapproved_fact:${block.id}:${factId}`,
          severity: "block",
          code: "unapproved_fact_used",
          message: `${BLOCK_LABEL[block.type]} 블록이 승인되지 않은 값(${fact.label}: ${fact.value})을 사용합니다.`,
          blockId: block.id,
          factId,
          targetTab: "facts",
        });
      }
    }

    // 5) 근거 없는 주장
    const claims = findUnexplainedClaims(text, facts, brandKit?.commonNotices ?? "");
    for (const token of [...claims.numbers, ...claims.words]) {
      issues.push({
        key: `claim:${block.id}:${token}`,
        severity: "block",
        code: "unapproved_claim",
        message: `"${token}" 표현의 근거가 승인된 사실에 없습니다.`,
        blockId: block.id,
        targetTab: "edit",
      });
    }

    // 6) 자리표시 문구
    const placeholders = findPlaceholders(text);
    if (placeholders.length > 0) {
      issues.push({
        key: `placeholder:${block.id}`,
        severity: "warn",
        code: "placeholder_text",
        message: `${BLOCK_LABEL[block.type]} 블록에 확인이 필요한 자리표시 문구가 있습니다.`,
        blockId: block.id,
        targetTab: "edit",
      });
    }

    // 7) 재검수 필요
    if (block.recheck) {
      issues.push({
        key: `recheck:${block.id}`,
        severity: "block",
        code: "recheck_needed",
        message: `승인값 변경으로 재검수가 필요합니다: ${block.recheckReason ?? "연관 블록"}`,
        blockId: block.id,
        targetTab: "review",
      });
    }

    // 8) 금칙어
    for (const word of brandKit?.bannedWords ?? []) {
      if (word && text.includes(word)) {
        issues.push({
          key: `banned:${block.id}:${word}`,
          severity: "block",
          code: "banned_word",
          message: `브랜드 금칙어 "${word}" 가 ${BLOCK_LABEL[block.type]} 블록에 있습니다.`,
          blockId: block.id,
          targetTab: "edit",
        });
      }
    }
  }

  // 대표 이미지 누락
  const hero = blocks.find((block) => block.type === "hero");
  if (hero && hero.visible && hero.type === "hero" && !hero.data.imagePhotoId) {
    issues.push({
      key: `hero_image:${hero.id}`,
      severity: "warn",
      code: "missing_photo",
      message: "대표 이미지 블록에 사진이 지정되지 않았습니다.",
      blockId: hero.id,
      targetTab: "edit",
    });
  }

  // 스펙표 비어 있음
  const spec = blocks.find((block) => block.type === "spec");
  if (spec && spec.type === "spec" && spec.visible && spec.data.rows.length === 0) {
    issues.push({
      key: `spec_empty:${spec.id}`,
      severity: "warn",
      code: "placeholder_text",
      message: "스펙표에 행이 없습니다. 확인된 정보를 사실 카드에 승인해 주세요.",
      blockId: spec.id,
      targetTab: "facts",
    });
  }

  const dismissed = new Set(project.dismissedIssues);
  const active = issues.filter((issue) => !(issue.severity === "warn" && dismissed.has(issue.key)));
  const blocking = active.filter((issue) => issue.severity === "block");

  return {
    issues,
    dismissed: project.dismissedIssues,
    blockingCount: blocking.length,
    warningCount: active.filter((issue) => issue.severity === "warn").length,
    canApprove: blocking.length === 0,
    canSaleExport: blocking.length === 0,
    canDraftExport: true,
  };
}
