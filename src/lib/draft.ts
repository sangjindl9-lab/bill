import { createBlock } from "@/lib/domain/blocks";
import type { Template } from "@/lib/domain/templates";
import {
  PHOTO_ROLE_LABEL,
  type AnyBlock,
  type BlockType,
  type BrandKit,
  type Fact,
  type FactKind,
  type Photo,
  type Project,
} from "@/lib/domain/types";

export interface DraftContext {
  project: Project;
  template: Template;
  photos: Photo[];
  facts: Fact[];
  factCandidates: Fact[];
  brandKit: BrandKit | null;
  approvedName: string | null;
}

export interface DraftScope {
  photoIds: string[];
  includeFactCandidates: boolean;
}

const POINT_KINDS: FactKind[] = [
  "material",
  "spec",
  "components",
  "certification",
  "origin",
  "color",
  "size",
];

const SPEC_KINDS: FactKind[] = [
  "spec",
  "model",
  "color",
  "size",
  "material",
  "origin",
  "certification",
];

function valueOf(fact: Fact): string {
  return fact.unit ? `${fact.value} ${fact.unit}` : fact.value;
}

/**
 * 승인된 사실만으로 초안 블록을 만든다.
 * - 확인되지 않은 값은 만들어 넣지 않고 "확인 필요" 자리표시로 남긴다.
 * - 외부 AI 없이도 동작한다(로컬 모드).
 */
export function generateDraft(context: DraftContext, scope?: DraftScope): AnyBlock[] {
  const approved = context.facts.filter((fact) => fact.status === "approved");
  const byKind = (kind: FactKind) => approved.filter((fact) => fact.kind === kind);

  const name = byKind("name")[0]?.value ?? null;
  const brand = byKind("brand")[0]?.value ?? null;
  const category = byKind("category")[0]?.value ?? null;

  const photos = scope?.photoIds?.length
    ? context.photos.filter((photo) => scope.photoIds.includes(photo.id))
    : context.photos;
  const heroPhoto = photos.find((photo) => photo.role === "hero") ?? photos[0] ?? null;

  const blocks: AnyBlock[] = [];
  let order = 0;
  const push = (type: BlockType, factRefs: string[] = [], mutate?: (block: AnyBlock) => void) => {
    const block = createBlock(type, context.template, order++);
    block.factRefs = factRefs;
    if (mutate) mutate(block);
    blocks.push(block);
  };

  const pushByName = (type: BlockType) => {
    if (!context.template.blockOrder.includes(type)) return false;
    return true;
  };

  // 1. 대표 이미지
  if (pushByName("hero")) {
    push("hero", [byKind("name")[0]?.id, byKind("brand")[0]?.id].filter(Boolean) as string[], (block) => {
      const data = block.data as Extract<AnyBlock, { type: "hero" }>["data"];
      data.heading = name ?? "상품명 미확인";
      data.subheading = [brand, category].filter(Boolean).join(" · ");
      data.imagePhotoId = heroPhoto?.id ?? null;
      data.badge = "";
    });
  }

  // 2. 후킹·공감 — 확인된 정보가 없으면 비워 둔다
  if (pushByName("hook")) {
    push("hook", [], (block) => {
      const data = block.data as Extract<AnyBlock, { type: "hook" }>["data"];
      data.eyebrow = "WHY THIS";
      data.title = context.template.labels.hook;
      data.body = "";
      data.bullets = [];
    });
  }

  // 3. 구매 포인트 — 승인된 사실만
  if (pushByName("points")) {
    push("points", approved.filter((fact) => POINT_KINDS.includes(fact.kind)).map((fact) => fact.id), (block) => {
      const data = block.data as Extract<AnyBlock, { type: "points" }>["data"];
      data.title = context.template.labels.points;
      const items = POINT_KINDS.flatMap((kind) =>
        byKind(kind).map((fact) => ({
          title: fact.label,
          body: valueOf(fact),
        })),
      ).slice(0, 4);
      if (items.length === 0) {
        items.push({
          title: "구매 포인트 확인 필요",
          body: "판매자가 확인한 특징을 입력해 주세요. (자동으로 만들지 않습니다)",
        });
      }
      data.items = items;
    });
  }

  // 3. 사진·확대 컷
  if (pushByName("gallery")) {
    push("gallery", [], (block) => {
      const data = block.data as Extract<AnyBlock, { type: "gallery" }>["data"];
      data.title = context.template.labels.gallery;
      data.items = photos.map((photo) => ({
        photoId: photo.id,
        caption: `${PHOTO_ROLE_LABEL[photo.role]} 사진`,
      }));
    });
  }

  // 4. 사용법 — 확인된 정보가 없으면 자리표시
  if (pushByName("usage")) {
    push("usage", [], (block) => {
      const data = block.data as Extract<AnyBlock, { type: "usage" }>["data"];
      data.title = context.template.labels.usage;
      data.steps = ["사용법을 입력해 주세요. (확인 필요)"];
    });
  }

  // 5. 옵션·스펙표 — 승인된 사실만
  if (pushByName("spec")) {
    push("spec", approved.filter((fact) => SPEC_KINDS.includes(fact.kind)).map((fact) => fact.id), (block) => {
      const data = block.data as Extract<AnyBlock, { type: "spec" }>["data"];
      data.title = context.template.labels.spec;
      data.rows = SPEC_KINDS.flatMap((kind) =>
        byKind(kind).map((fact) => ({ label: fact.label, value: valueOf(fact) })),
      );
      data.showOptions = true;
    });
  }

  // 6. 구성품·주의사항
  if (pushByName("components")) {
    push("components", [...byKind("components"), ...byKind("caution")].map((fact) => fact.id), (block) => {
      const data = block.data as Extract<AnyBlock, { type: "components" }>["data"];
      data.title = context.template.labels.components;
      data.items = byKind("components").flatMap((fact) =>
        fact.value.split(/[,·]/).map((value) => value.trim()).filter(Boolean),
      );
      data.cautions = byKind("caution").map(valueOf);
    });
  }

  // 7. FAQ·배송/교환
  if (pushByName("faq")) {
    push("faq", [], (block) => {
      const data = block.data as Extract<AnyBlock, { type: "faq" }>["data"];
      data.title = context.template.labels.faq;
      data.items = [];
      data.shipping = context.brandKit?.commonNotices?.trim()
        ? context.brandKit.commonNotices.trim()
        : "배송 정책을 입력해 주세요. (확인 필요)";
      data.exchange = "교환·반품 정책을 입력해 주세요. (확인 필요)";
    });
  }

  return blocks;
}
