import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";
import { blockPlainText } from "@/lib/domain/blocks";
import {
  addFact,
  createVersion,
  duplicateAsTemplate,
  updateFact,
} from "@/lib/services/projectService";
import { computeReview } from "@/lib/review";
import { approveFact, makeProject } from "./helpers";

describe("승인값 변경 → 재검수 표시", () => {
  it("500mL → 450mL 로 바꾸면 연관 블록만 재검수가 붙고 과거 출력은 그대로다", async () => {
    const { project, repos } = await makeProject({ photos: 2, title: "재검수 테스트 텀블러" });
    approveFact(repos, project, "sku", "SKU", "RECHECK-1");
    approveFact(repos, project, "name", "상품명", "재검수 테스트 텀블러");
    approveFact(repos, project, "category", "카테고리", "생활용품 > 텀블러");
    const capacityId = approveFact(repos, project, "spec", "용량", "500", "mL");

    const blocks = generateDraft({
      project,
      template: getTemplate(project.templateId),
      photos: repos.photos.list(project.id),
      facts: repos.facts.list(project.id),
      factCandidates: [],
      brandKit: null,
      approvedName: "재검수 테스트 텀블러",
    }).map((block, index) => ({ ...block, id: `${project.id}-b${index}-${block.type}`, projectId: project.id }));
    repos.blocks.replaceAll(project.id, blocks);

    // 과거 출력본(생성 시점 스냅샷)을 남긴다.
    const pastOutputId = randomUUID();
    repos.outputs.insert({
      id: pastOutputId,
      projectId: project.id,
      kind: "jpg",
      filename: "RECHECK-1_ko_naver_smartstore_v001_01.jpg",
      path: "dummy",
      bytes: 10,
      projectVersion: 1,
      templateVersion: "1.0.0",
      channelPresetId: "naver_smartstore",
      channelVersion: "2026-12-07",
      snapshot: {
        project: {
          title: project.title,
          status: "draft",
          templateId: project.templateId,
          channelPresetId: project.channelPresetId,
        },
        facts: repos.facts.list(project.id),
        blocks,
        photos: repos.photos.list(project.id),
      },
      createdAt: new Date().toISOString(),
    });

    const result = updateFact(repos, project, capacityId, { value: "450", approve: true });
    expect(result.fact.value).toBe("450");
    expect(result.fact.previousValue).toBe("500");

    const updated = repos.blocks.list(project.id);
    const rechecked = updated.filter((block) => block.recheck).map((block) => block.type).sort();
    expect(rechecked).toEqual(["points", "spec"]);
    const spec = updated.find((block) => block.type === "spec");
    if (spec?.type === "spec") {
      expect(spec.recheckReason).toContain("500");
      expect(spec.data.rows).toContainEqual({ label: "용량", value: "500 mL" });
    }
    const gallery = updated.find((block) => block.type === "gallery");
    expect(gallery?.recheck).toBe(false);

    // 과거 출력본은 500mL 그대로 유지된다.
    const past = repos.outputs.get(pastOutputId);
    const pastSpec = past?.snapshot.blocks.find((block) => block.type === "spec");
    if (pastSpec?.type === "spec") {
      expect(pastSpec.data.rows).toContainEqual({ label: "용량", value: "500 mL" });
    }

    const review = computeReview(
      repos.projects.get(project.id)!,
      updated,
      repos.facts.list(project.id),
      repos.photos.list(project.id),
      null,
    );
    expect(review.canApprove).toBe(false);
    expect(review.issues.some((issue) => issue.code === "recheck_needed")).toBe(true);
  });

  it("승인값을 덮어쓰지 않고 충돌로 남긴다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    const fact = addFact(repos, project, {
      kind: "spec",
      label: "용량",
      value: "500",
      unit: "mL",
      source: "seller_input",
    });
    updateFact(repos, project, fact.id, { value: "500", approve: true });

    const conflicting = addFact(repos, project, {
      kind: "spec",
      label: "용량",
      value: "450",
      unit: "mL",
      source: "supplier_doc",
    });
    expect(conflicting.status).toBe("conflict");
    const stored = repos.facts.get(project.id, fact.id);
    expect(stored?.value).toBe("500");
    expect(stored?.conflictValue).toBe("450");

    const resolved = updateFact(repos, project, fact.id, { value: "450", approve: true });
    expect(resolved.fact.value).toBe("450");
    expect(resolved.fact.conflictValue).toBeNull();
  });
});

describe("템플릿 복제 — 상품 정보는 따라오지 않는다", () => {
  it("레이아웃·스타일만 복제되고 사진·SKU·사양은 비어 있다", async () => {
    const { project, repos } = await makeProject({ photos: 2, title: "원본 상품" });
    approveFact(repos, project, "sku", "SKU", "ORIG-1");
    approveFact(repos, project, "name", "상품명", "원본 상품");
    approveFact(repos, project, "spec", "용량", "500", "mL");
    const blocks = generateDraft({
      project,
      template: getTemplate(project.templateId),
      photos: repos.photos.list(project.id),
      facts: repos.facts.list(project.id),
      factCandidates: [],
      brandKit: null,
      approvedName: "원본 상품",
    }).map((block, index) => ({ ...block, id: `${project.id}-src${index}`, projectId: project.id }));
    repos.blocks.replaceAll(project.id, blocks);

    const copy = duplicateAsTemplate(repos, project, "copy-owner");

    expect(repos.photos.list(copy.id)).toHaveLength(0);
    expect(repos.facts.list(copy.id)).toHaveLength(0);
    const copied = repos.blocks.list(copy.id);
    expect(copied).toHaveLength(blocks.length);
    const hero = copied.find((block) => block.type === "hero");
    if (hero?.type === "hero") {
      expect(hero.data.heading).toBe("상품명 미확인");
      expect(hero.data.imagePhotoId).toBeNull();
      expect(hero.factRefs).toEqual([]);
    }
    const spec = copied.find((block) => block.type === "spec");
    if (spec?.type === "spec") {
      expect(spec.data.rows).toEqual([]);
    }
    // 스타일은 유지된다
    expect(copied[0].style).toEqual(blocks[0].style);
  });
});

describe("버전", () => {
  it("이름 있는 버전을 만들고 복구할 수 있다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    approveFact(repos, project, "name", "상품명", "버전 상품");
    const blocks = generateDraft({
      project,
      template: getTemplate(project.templateId),
      photos: repos.photos.list(project.id),
      facts: repos.facts.list(project.id),
      factCandidates: [],
      brandKit: null,
      approvedName: "버전 상품",
    }).map((block, index) => ({ ...block, id: `${project.id}-v${index}`, projectId: project.id }));
    repos.blocks.replaceAll(project.id, blocks);
    repos.projects.update(project.id, { status: "needs_review" });

    createVersion(repos, project, "1차 승인본");
    const versions = repos.versions.list(project.id);
    expect(versions).toHaveLength(1);
    expect(versions[0].snapshot.blocks.length).toBe(blocks.length);
    expect(blockPlainText(versions[0].snapshot.blocks[0])).toContain("버전 상품");
  });
});
