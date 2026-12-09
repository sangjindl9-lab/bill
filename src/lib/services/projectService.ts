import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { createBlock } from "@/lib/domain/blocks";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import { getTemplate } from "@/lib/domain/templates";
import {
  BLOCK_LABEL,
  type AnyBlock,
  type BrandKit,
  type Fact,
  type Photo,
  type OutputRecord,
  type Project,
  type ProjectBundle,
  type ProjectSnapshot,
  type ProjectStatus,
} from "@/lib/domain/types";
import { analyzeImage, photoWarnings, suggestRole } from "@/lib/photos/analyze";
import { encodePhash, isNearDuplicate, perceptualHash } from "@/lib/photos/similarity";
import type { Repositories } from "@/lib/repositories";
import { computeReview } from "@/lib/review";
import { HttpError, badRequest, conflict, notFound, unprocessable } from "@/lib/security/errors";
import { getStorage, storageKeys, type FileStorage } from "@/lib/storage";
import { autoAttachBanners } from "@/lib/services/bannerService";
import { planOverview } from "@/lib/plans/service";
import { recordProjectCreated } from "@/lib/plans/usage";
import { isFreeTrial } from "@/lib/plans/quota";
import { markAccountTrialUsed } from "@/lib/security/trial";

export interface CreateProjectInput {
  ownerKey: string;
  title: string;
  templateId: string;
  channelPresetId: string;
  files: { name: string; buffer: Buffer }[];
  /** 샘플 체험 프로젝트 — 무료 크레딧(건수)에 세지 않는다 */
  sample?: boolean;
}

export const MAX_PHOTOS = 4;

/** 사진 업로드 → 프로젝트 생성 (업로드만으로 유료 호출은 하지 않는다) */
export async function createProject(
  repos: Repositories,
  storage: FileStorage,
  input: CreateProjectInput,
): Promise<Project> {
  if (input.files.length < 1) throw badRequest("상품 사진을 1장 이상 올려 주세요.");
  if (input.files.length > MAX_PHOTOS) throw badRequest(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`);

  const template = getTemplate(input.templateId);
  const channel = getChannelPreset(input.channelPresetId);

  const projectId = randomUUID();
  const analyses = [];
  for (const file of input.files) {
    if (file.buffer.byteLength > config.maxUploadBytes) {
      throw new HttpError(413, `사진 한 장은 ${Math.round(config.maxUploadBytes / 1024 / 1024)}MB 이하만 올릴 수 있습니다.`);
    }
    try {
      analyses.push({ file, analysis: await analyzeImage(file.buffer), phash: encodePhash(await perceptualHash(file.buffer)) });
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "사진을 읽지 못했습니다.");
    }
  }

  const project = repos.projects.create({
    id: projectId,
    ownerKey: input.ownerKey,
    title: input.title.trim() || analyses[0].file.name.replace(/\.[^.]+$/, "") || "새 상품",
    status: "draft",
    templateId: template.id,
    channelPresetId: channel.id,
    brandKitId: null,
    dismissedIssues: [],
    approvedAt: null,
    downloadedAt: null,
    isSample: Boolean(input.sample),
  });

  for (let index = 0; index < analyses.length; index++) {
    const { file, analysis, phash } = analyses[index];
    const photoId = randomUUID();
    const key = storageKeys.original(projectId, photoId, analysis.ext);
    await storage.put(key, file.buffer);

    const similar = index > 0 ? analyses.slice(0, index).find((other) => isNearDuplicate(other.phash, phash)) : undefined;

    const role = suggestRole(index);
    const warnings = photoWarnings({
      width: analysis.width,
      height: analysis.height,
      blurVariance: analysis.blurVariance,
      role,
      similarTo: similar ? similar.file.name : undefined,
    });

    repos.photos.insert({
      id: photoId,
      projectId,
      originalName: file.name,
      mime: analysis.mime,
      width: analysis.width,
      height: analysis.height,
      bytes: analysis.bytes,
      role,
      roleSource: "suggested",
      warnings,
      orderIndex: index,
      createdAt: new Date().toISOString(),
      phash,
    });
  }

  // 자동 첨부 ON 인 고정 배너를 상단/하단에 붙인다 (실패해도 프로젝트는 만든다).
  await autoAttachBanners(repos, storage, project);

  recordProjectAccounting(repos, project);

  return project;
}

/**
 * 프로젝트를 실제로 만든 뒤의 사용량 기록.
 * - 월별 누적 카운터에 남긴다(프로젝트를 지워도 줄지 않는다).
 * - 무료 체험 회원이면 계정 자체(trial-used)에도 체험 소진을 남긴다(샘플 제외).
 * 복제(duplicateAsTemplate)처럼 프로젝트를 만드는 다른 경로도 이 함수를 부른다.
 */
export function recordProjectAccounting(repos: Repositories, project: Project): void {
  if (project.isSample) return; // 샘플 체험은 건수에서 제외
  recordProjectCreated(repos, project.ownerKey);
  if (isFreeTrial(planOverview(repos, project.ownerKey))) {
    markAccountTrialUsed(repos, project.ownerKey);
  }
}

export function loadBundle(repos: Repositories, project: Project): ProjectBundle {
  const photos = repos.photos.list(project.id);
  const derivatives = repos.derivatives.list(project.id);
  const facts = repos.facts.list(project.id);
  const blocks = repos.blocks.list(project.id);
  const outputs = repos.outputs.list(project.id);
  const versions = repos.versions.list(project.id);
  const brandKit = project.brandKitId ? repos.brandKits.get(project.brandKitId) : null;
  const template = getTemplate(project.templateId);
  const channel = getChannelPreset(project.channelPresetId);
  const review = computeReview(project, blocks, facts, photos, brandKit);

  return {
    project,
    photos,
    derivatives,
    facts,
    blocks,
    outputs,
    versions,
    brandKit,
    review,
    template: { id: template.id, name: template.name, version: template.version },
    channel: {
      id: channel.id,
      name: channel.name,
      width: channel.width,
      maxHeight: channel.maxHeight,
      maxBytes: channel.maxBytes,
      sourceUrl: channel.sourceUrl,
      checkedAt: channel.checkedAt,
      notes: channel.notes,
      verified: channel.verified,
    },
  };
}

export function getProjectOrThrow(
  repos: Repositories,
  projectId: string,
  ownerKey: string | null,
): Project {
  const project = repos.projects.get(projectId);
  if (!ownerKey) throw new HttpError(401, "접근 권한이 없습니다.");
  if (!project) throw notFound("프로젝트를 찾을 수 없습니다.");
  if (project.ownerKey !== ownerKey) throw new HttpError(403, "이 프로젝트에 접근할 수 없습니다.");
  return project;
}

export function snapshotOf(bundle: ProjectBundle): ProjectSnapshot {
  return {
    project: {
      title: bundle.project.title,
      status: bundle.project.status,
      templateId: bundle.project.templateId,
      channelPresetId: bundle.project.channelPresetId,
    },
    facts: bundle.facts,
    blocks: bundle.blocks,
    photos: bundle.photos,
  };
}

export function setStatus(repos: Repositories, project: Project, status: ProjectStatus): void {
  repos.projects.update(project.id, {
    status,
    approvedAt: status === "approved" ? new Date().toISOString() : project.approvedAt,
    downloadedAt: status === "downloaded" ? new Date().toISOString() : project.downloadedAt,
  });
}

export function submitForReview(repos: Repositories, project: Project): void {
  if (project.status !== "draft" && project.status !== "needs_review") {
    throw conflict("현재 상태에서는 검수를 요청할 수 없습니다.");
  }
  setStatus(repos, project, "needs_review");
}

export function approveProject(repos: Repositories, project: Project): void {
  const bundle = loadBundle(repos, project);
  if (!bundle.review.canApprove) {
    throw unprocessable(
      `판매용 출력을 막는 항목이 ${bundle.review.blockingCount}건 남아 있어 승인할 수 없습니다.`,
      "review_blocked",
    );
  }
  setStatus(repos, project, "approved");
}

export function rejectProject(repos: Repositories, project: Project): void {
  if (project.status !== "needs_review" && project.status !== "approved") {
    throw conflict("검수 요청 또는 승인 상태에서만 반려할 수 있습니다.");
  }
  setStatus(repos, project, "draft");
}

export function dismissIssue(repos: Repositories, project: Project, key: string): void {
  const bundle = loadBundle(repos, project);
  const issue = bundle.review.issues.find((item) => item.key === key);
  if (!issue) throw notFound("검수 항목을 찾지 못했습니다.");
  if (issue.severity === "block") {
    throw badRequest("필수 정보·미승인 주장처럼 판매용 출력을 막는 항목은 숨길 수 없습니다.");
  }
  const next = Array.from(new Set([...project.dismissedIssues, key]));
  repos.projects.update(project.id, { dismissedIssues: next });
}

/* ─────────────────────────── 버전 ─────────────────────────── */

export function createVersion(repos: Repositories, project: Project, name: string): void {
  const bundle = loadBundle(repos, project);
  repos.versions.insert({
    id: randomUUID(),
    projectId: project.id,
    name: name.trim() || `버전 ${new Date().toLocaleString("ko-KR")}`,
    snapshot: snapshotOf(bundle),
    createdAt: new Date().toISOString(),
  });
}

export function restoreVersion(repos: Repositories, project: Project, versionId: string): void {
  const version = repos.versions.get(project.id, versionId);
  if (!version) throw notFound("버전을 찾지 못했습니다.");
  repos.transaction(() => {
    for (const fact of repos.facts.list(project.id)) repos.facts.remove(project.id, fact.id);
    for (const fact of version.snapshot.facts) repos.facts.insert({ ...fact, projectId: project.id });
    repos.blocks.replaceAll(project.id, version.snapshot.blocks);
    repos.projects.update(project.id, {
      title: version.snapshot.project.title || project.title,
      channelPresetId: version.snapshot.project.channelPresetId,
      status: "needs_review",
    });
  });
}

/* ─────────────────────────── 템플릿 복제 ─────────────────────────── */

/**
 * 레이아웃과 스타일만 복제한다.
 * 이전 상품의 사진·SKU·사양·판매 조건(사실 카드)은 가져오지 않는다.
 */
export function duplicateAsTemplate(
  repos: Repositories,
  source: Project,
  ownerKey: string,
): Project {
  const template = getTemplate(source.templateId);
  const project = repos.projects.create({
    id: randomUUID(),
    ownerKey,
    title: `${source.title} (템플릿 복제)`,
    status: "draft",
    templateId: source.templateId,
    channelPresetId: source.channelPresetId,
    brandKitId: source.brandKitId,
    dismissedIssues: [],
    approvedAt: null,
    downloadedAt: null,
    // 복제본은 사용자의 실제 상세페이지이므로 샘플로 치지 않는다(크레딧에 포함).
    isSample: false,
  });

  const sourceBlocks = repos.blocks.list(source.id);
  const blocks = sourceBlocks.map((block, index) => {
    const fresh = createBlock(block.type, template, index);
    return {
      ...fresh,
      id: randomUUID(),
      projectId: project.id,
      visible: block.visible,
      style: block.style,
      data: fresh.data, // 내용(사진·SKU·사양)은 비운다
      factRefs: [],
    } as AnyBlock;
  });
  repos.blocks.replaceAll(project.id, blocks);
  recordProjectAccounting(repos, project);
  return project;
}

/* ─────────────────────────── 사실(원본 카드) ─────────────────────────── */

const SPEC_LIKE = new Set(["spec", "model", "color", "size", "material", "origin", "certification"]);

export interface FactInput {
  kind: Fact["kind"];
  label: string;
  value: string;
  unit?: string | null;
  source: Fact["source"];
  evidence?: string | null;
}

export function addFact(repos: Repositories, project: Project, input: FactInput): Fact {
  const facts = repos.facts.list(project.id);
  const existing = facts.find(
    (fact) => fact.kind === input.kind && fact.label === input.label,
  );
  const timestamp = new Date().toISOString();
  // 사진 속 글자(OCR) 후보는 같은 항목에 서로 다른 값이 있을 수 있으므로 덮어쓰지 않고 각각 남긴다.
  const keepAsCandidate = input.source === "ocr" && existing !== undefined && existing.value !== input.value;

  if (existing && !keepAsCandidate) {
    if (existing.status === "approved" && existing.value !== input.value) {
      // 승인값은 덮어쓰지 않는다. 충돌로 남겨 사람이 비교·선택하게 한다.
      repos.facts.update(project.id, existing.id, {
        status: "conflict",
        conflictValue: input.value,
        evidence: input.evidence ?? existing.evidence,
      });
      return { ...existing, status: "conflict", conflictValue: input.value, updatedAt: timestamp };
    }
    repos.facts.update(project.id, existing.id, {
      value: input.value,
      unit: input.unit ?? existing.unit,
      source: input.source,
      evidence: input.evidence ?? existing.evidence,
      status: existing.status === "approved" ? "approved" : "unverified",
    });
    return {
      ...existing,
      value: input.value,
      unit: input.unit ?? existing.unit,
      source: input.source,
      updatedAt: timestamp,
    };
  }

  const fact: Fact = {
    id: randomUUID(),
    projectId: project.id,
    kind: input.kind,
    label: input.label,
    value: input.value,
    unit: input.unit ?? null,
    source: input.source,
    evidence: input.evidence ?? null,
    status: "unverified",
    previousValue: null,
    conflictValue: null,
    updatedAt: timestamp,
    createdAt: timestamp,
  };
  repos.facts.insert(fact);
  return fact;
}

/** 승인값 변경 시 영향받는 블록에만 '재검수 필요'를 표시한다. */
export function propagateRecheck(
  repos: Repositories,
  projectId: string,
  fact: Fact,
  oldValue: string | null,
): string[] {
  const blocks = repos.blocks.list(projectId);
  const affected: string[] = [];
  for (const block of blocks) {
    const text = JSON.stringify(block.data);
    const related =
      block.factRefs.includes(fact.id) ||
      (block.type === "spec" && SPEC_LIKE.has(fact.kind)) ||
      (oldValue ? text.includes(oldValue) : false);
    if (!related) continue;
    repos.blocks.update(projectId, block.id, {
      recheck: true,
      recheckReason: `${fact.label} ${oldValue ?? "(이전 값)"} → ${fact.value}`,
    });
    affected.push(block.id);
  }
  return affected;
}

export function updateFact(
  repos: Repositories,
  project: Project,
  factId: string,
  patch: {
    value: string;
    unit?: string | null;
    source?: Fact["source"];
    evidence?: string | null;
    approve?: boolean;
    reject?: boolean;
  },
): { fact: Fact; recheckedBlocks: string[] } {
  const existing = repos.facts.get(project.id, factId);
  if (!existing) throw notFound("사실 항목을 찾지 못했습니다.");

  const oldValue = existing.value;
  const nextValue = patch.value.trim();
  if (!nextValue) throw badRequest("값을 입력해 주세요.");

  const rechecked: string[] = [];

  // 후보를 "사용 안 함" 으로 내린다 — 페이지·검수에서 빠진다.
  if (patch.reject) {
    repos.facts.update(project.id, factId, { value: nextValue, status: "rejected" });
    const rejected = repos.facts.get(project.id, factId);
    if (!rejected) throw notFound("사실 항목을 찾지 못했습니다.");
    return { fact: rejected, recheckedBlocks: [] };
  }

  if (patch.approve) {
    if (existing.status === "conflict" && existing.conflictValue) {
      // 충돌 해결: 제안값을 새 승인값으로 확정
      repos.facts.update(project.id, factId, {
        value: nextValue,
        unit: patch.unit ?? existing.unit,
        status: "approved",
        previousValue: oldValue,
        conflictValue: null,
      });
      rechecked.push(...propagateRecheck(repos, project.id, { ...existing, value: nextValue }, oldValue));
    } else if (existing.status === "approved" && oldValue !== nextValue) {
      repos.facts.update(project.id, factId, {
        value: nextValue,
        unit: patch.unit ?? existing.unit,
        status: "approved",
        previousValue: oldValue,
      });
      rechecked.push(...propagateRecheck(repos, project.id, { ...existing, value: nextValue }, oldValue));
    } else {
      repos.facts.update(project.id, factId, {
        value: nextValue,
        unit: patch.unit ?? existing.unit,
        source: patch.source ?? existing.source,
        evidence: patch.evidence ?? existing.evidence,
        status: "approved",
      });
    }
  } else {
    repos.facts.update(project.id, factId, {
      value: nextValue,
      unit: patch.unit ?? existing.unit,
      source: patch.source ?? existing.source,
      evidence: patch.evidence ?? existing.evidence,
      status: existing.status === "approved" || existing.status === "rejected" ? "unverified" : existing.status,
    });
  }

  // 같은 항목(모델명 등)의 다른 후보는 승인과 동시에 "사용 안 함" 으로 내려
  // 승인값이 두 개로 갈라지거나 충돌 표시가 남지 않게 한다.
  if (patch.approve) {
    for (const other of repos.facts.list(project.id)) {
      if (other.id === factId || other.kind !== existing.kind) continue;
      // 사진·AI 후보만 자동으로 내린다. 판매자가 직접 넣은 값은 건드리지 않는다.
      if (other.source !== "ocr" && other.source !== "ai_suggestion") continue;
      if (other.status === "rejected") continue;
      if (other.value.trim() === nextValue) continue;
      repos.facts.update(project.id, other.id, { value: other.value, status: "rejected" });
    }
  }

  const updated = repos.facts.get(project.id, factId);
  if (!updated) throw notFound("사실 항목을 찾지 못했습니다.");
  return { fact: updated, recheckedBlocks: rechecked };
}

/* ─────────────────────────── 사진 ─────────────────────────── */

export async function addPhoto(
  repos: Repositories,
  storage: FileStorage,
  project: Project,
  file: { name: string; buffer: Buffer },
): Promise<Photo> {
  const existing = repos.photos.list(project.id).filter((photo) => photo.role !== "banner");
  if (existing.length >= MAX_PHOTOS) throw badRequest(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있습니다.`);
  if (file.buffer.byteLength > config.maxUploadBytes) {
    throw new HttpError(413, `사진 한 장은 ${Math.round(config.maxUploadBytes / 1024 / 1024)}MB 이하만 올릴 수 있습니다.`);
  }

  let analysis;
  let phash: string;
  try {
    analysis = await analyzeImage(file.buffer);
    phash = encodePhash(await perceptualHash(file.buffer));
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "사진을 읽지 못했습니다.");
  }

  const photoId = randomUUID();
  await storage.put(storageKeys.original(project.id, photoId, analysis.ext), file.buffer);

  const similar = existing.find((photo) => isNearDuplicate(photo.phash, phash));

  const role = suggestRole(existing.length);
  const warnings = photoWarnings({
    width: analysis.width,
    height: analysis.height,
    blurVariance: analysis.blurVariance,
    role,
    similarTo: similar?.originalName,
  });

  const photo: Photo = {
    id: photoId,
    projectId: project.id,
    originalName: file.name,
    mime: analysis.mime,
    width: analysis.width,
    height: analysis.height,
    bytes: analysis.bytes,
    role,
    roleSource: "suggested",
    warnings,
    orderIndex: existing.length,
    createdAt: new Date().toISOString(),
    phash,
  };
  repos.photos.insert(photo);
  return photo;
}

export function updatePhotoRole(
  repos: Repositories,
  project: Project,
  photoId: string,
  role: ProjectBundle["photos"][number]["role"],
): void {
  const photo = repos.photos.get(project.id, photoId);
  if (!photo) throw notFound("사진을 찾지 못했습니다.");
  repos.photos.updateRole(project.id, photoId, role, "user");
}

/** 출력물에 쓸 이미지 파일 경로 (프로젝트 접근 검사 후) */
export function photoFileKey(project: Project, photo: ProjectBundle["photos"][number]): string {
  const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
  return storageKeys.original(project.id, photo.id, ext);
}

export function brandKitOf(repos: Repositories, project: Project): BrandKit | null {
  return project.brandKitId ? repos.brandKits.get(project.brandKitId) : null;
}

export function listProjectOutputs(repos: Repositories, projectId: string): OutputRecord[] {
  return repos.outputs.list(projectId);
}

export function blockedBlockLabels(bundle: ProjectBundle): string[] {
  const ids = new Set(
    bundle.review.issues.filter((issue) => issue.severity === "block" && issue.blockId).map((issue) => issue.blockId),
  );
  return bundle.blocks
    .filter((block) => ids.has(block.id))
    .map((block) => `${BLOCK_LABEL[block.type]}`);
}

export { getStorage };
