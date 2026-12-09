import { randomUUID } from "node:crypto";
import { BATCH_FIELD_LABEL, BATCH_REQUIRED_FIELDS, type BatchField, type BatchJob, type BatchRow, type BatchValidationIssue } from "@/lib/domain/phase23";
import { getTemplate } from "@/lib/domain/templates";
import type { Fact } from "@/lib/domain/types";
import { generateDraft } from "@/lib/draft";
import type { Repositories } from "@/lib/repositories";
import { badRequest, notFound, unprocessable } from "@/lib/security/errors";
import { createProject, addFact, loadBundle } from "@/lib/services/projectService";
import { getStorage, type FileStorage } from "@/lib/storage";
import { assertBatchAllowed } from "@/lib/plans/quota";
import { guessMapping, parseBatchFile, rowFromMapping } from "./parse";
import { createNotification } from "@/lib/notifications/service";
import { dispatchWebhookEvent } from "@/lib/webhooks/service";

const MAX_ROWS = 200;
const MAX_PHOTOS = 40;
const RUN_BATCH_SIZE = 4;

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function photoBaseName(key: string): string {
  const file = key.split("/").pop() ?? key;
  return file.replace(/^\d+-/, "").replace(/\.[^.]+$/, "");
}

function normalizeSku(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, "");
}

function matchPhotos(files: { name: string; key: string }[], sku: string): string[] {
  const target = normalizeSku(sku);
  if (!target) return [];
  const matched = files
    .filter((file) => {
      const base = normalizeSku(photoBaseName(file.key));
      return base === target || base.startsWith(`${target}1`) || base.startsWith(`${target}2`) || base.startsWith(`${target}_`);
    })
    .slice(0, 2)
    .map((file) => file.key);
  return matched;
}

export interface CreateBatchInput {
  ownerKey: string;
  name: string;
  fileName: string;
  fileBuffer: Buffer;
  photos: { name: string; buffer: Buffer }[];
}

export async function createBatchJob(
  repos: Repositories,
  input: CreateBatchInput,
  storage: FileStorage = getStorage(),
): Promise<{ job: BatchJob; rows: BatchRow[] }> {
  let table;
  try {
    table = await parseBatchFile(input.fileName, input.fileBuffer);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "파일을 읽지 못했습니다.");
  }
  if (table.rows.length > MAX_ROWS) throw badRequest(`한 번에 ${MAX_ROWS}행까지 올릴 수 있습니다.`);
  if (table.rows.length === 0) throw badRequest("데이터 행이 없습니다.");
  if (input.photos.length > MAX_PHOTOS) throw badRequest(`사진은 ${MAX_PHOTOS}장까지 함께 올릴 수 있습니다.`);

  // 일괄 제작도 회원의 이번 달 잔여 건수를 그대로 쓴다. 무료 체험은 막고, 남은 건수보다 많으면 402.
  assertBatchAllowed(repos, input.ownerKey, table.rows.length);

  const mapping = guessMapping(table.headers);
  const jobId = randomUUID();
  const timestamp = new Date().toISOString();

  const storedPhotos: { name: string; key: string }[] = [];
  for (let index = 0; index < input.photos.length; index++) {
    const photo = input.photos[index];
    const key = `batch/${jobId}/photos/${index}-${sanitizeFileName(photo.name)}`;
    await storage.put(key, photo.buffer);
    storedPhotos.push({ name: photo.name, key });
  }

  const job: BatchJob = {
    id: jobId,
    ownerKey: input.ownerKey,
    name: input.name.trim() || input.fileName.replace(/\.[^.]+$/, ""),
    sourceName: input.fileName,
    status: "draft",
    mapping,
    rowsTotal: table.rows.length,
    rowsDone: 0,
    rowsFailed: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  repos.batch.createJob(job);

  const rows: BatchRow[] = table.rows.map((row, index) => {
    const payload = rowFromMapping(table.headers, row, mapping);
    const sku = payload.sku ?? "";
    const name = payload.name ?? "";
    return {
      id: randomUUID(),
      jobId,
      rowIndex: index,
      sku,
      name,
      status: "pending",
      payload,
      photoRefs: matchPhotos(storedPhotos, sku),
      projectId: null,
      error: null,
      attempts: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
  for (const row of rows) repos.batch.insertRow(row);

  return { job, rows };
}

export function validateBatchRows(rows: BatchRow[]): BatchValidationIssue[] {
  const issues: BatchValidationIssue[] = [];
  const seen = new Map<string, number[]>();

  for (const row of rows) {
    for (const field of BATCH_REQUIRED_FIELDS) {
      if (!row.payload[field]) {
        issues.push({
          rowIndex: row.rowIndex,
          sku: row.sku,
          code: "missing_required",
          message: `${BATCH_FIELD_LABEL[field]} 값이 비어 있습니다.`,
        });
      }
    }
    if (!row.photoRefs.length) {
      issues.push({
        rowIndex: row.rowIndex,
        sku: row.sku,
        code: "missing_photo",
        message: "같은 SKU 이름의 사진 파일을 찾지 못했습니다.",
      });
    }
    if (row.sku) {
      const key = normalizeSku(row.sku);
      seen.set(key, [...(seen.get(key) ?? []), row.rowIndex]);
    }
  }

  for (const [sku, indexes] of seen) {
    if (indexes.length < 2) continue;
    for (const rowIndex of indexes) {
      issues.push({
        rowIndex,
        sku,
        code: "duplicate_sku",
        message: `SKU "${sku}" 가 여러 행(${indexes.map((index) => index + 2).join(", ")}행)에 있습니다.`,
      });
    }
  }
  return issues;
}

export interface RunBatchResult {
  job: BatchJob;
  rows: BatchRow[];
  processed: string[];
  remaining: number;
  errors: { rowId: string; rowIndex: number; message: string }[];
}

export async function runBatchRows(
  repos: Repositories,
  ownerKey: string,
  jobId: string,
  rowIds: string[] | null,
  storage: FileStorage = getStorage(),
): Promise<RunBatchResult> {
  const job = repos.batch.getJob(jobId);
  if (!job) throw notFound("일괄 작업을 찾지 못했습니다.");
  if (job.ownerKey !== ownerKey) throw notFound("일괄 작업을 찾지 못했습니다.");

  const allRows = repos.batch.listRows(jobId);
  const issues = validateBatchRows(allRows);
  const duplicateRowIds = new Set(
    issues.filter((issue) => issue.code === "duplicate_sku").map((issue) => issue.rowIndex),
  );

  const candidates = allRows.filter((row) => {
    if (rowIds && !rowIds.includes(row.id)) return false;
    return row.status === "pending" || row.status === "failed";
  });
  const selected = candidates.slice(0, RUN_BATCH_SIZE);
  const processed: string[] = [];
  const errors: RunBatchResult["errors"] = [];

  // 실행 시점에 다시 검사한다: 무료 체험은 불가, 실행할 행 수만큼 잔여 건수가 있어야 한다.
  // (생성 시점에 잔여가 있었어도 그 사이 다른 프로젝트를 만들었으면 여기서 막힌다)
  if (selected.length > 0) assertBatchAllowed(repos, ownerKey, selected.length);

  repos.batch.updateJob(jobId, { status: "running" });

  for (const row of selected) {
    repos.batch.updateRow(row.id, { status: "running", attempts: row.attempts + 1, error: null });

    const requiredMissing = BATCH_REQUIRED_FIELDS.filter((field) => !row.payload[field]);
    if (requiredMissing.length > 0) {
      const message = `필수값 누락: ${requiredMissing.map((field) => BATCH_FIELD_LABEL[field]).join(", ")}`;
      repos.batch.updateRow(row.id, { status: "failed", error: message });
      errors.push({ rowId: row.id, rowIndex: row.rowIndex, message });
      continue;
    }
    if (duplicateRowIds.has(row.rowIndex)) {
      const message = "중복 SKU 행입니다. SKU 를 고친 뒤 다시 시도해 주세요.";
      repos.batch.updateRow(row.id, { status: "failed", error: message });
      errors.push({ rowId: row.id, rowIndex: row.rowIndex, message });
      continue;
    }
    if (row.photoRefs.length === 0) {
      const message = "같은 SKU 이름의 사진이 없습니다. 사진 파일 이름을 SKU 와 같게 올려 주세요.";
      repos.batch.updateRow(row.id, { status: "failed", error: message });
      errors.push({ rowId: row.id, rowIndex: row.rowIndex, message });
      continue;
    }

    let createdProjectId: string | null = null;
    try {
      const files: { name: string; buffer: Buffer }[] = [];
      for (const key of row.photoRefs.slice(0, 2)) {
        if (!storage.exists(key)) continue;
        files.push({ name: photoBaseName(key) + (key.includes(".") ? `.${key.split(".").pop()}` : ".png"), buffer: await storage.get(key) });
      }
      if (files.length === 0) throw new Error("매칭된 사진 파일을 읽지 못했습니다.");

      const project = await createProject(repos, storage, {
        ownerKey: job.ownerKey,
        title: row.payload.name ?? row.sku,
        templateId: "living",
        channelPresetId: "naver_smartstore",
        files,
      });
      createdProjectId = project.id;

      for (const [field, value] of Object.entries(row.payload) as [BatchField, string][]) {
        if (!value) continue;
        addFact(repos, project, {
          kind: field,
          label: BATCH_FIELD_LABEL[field],
          value,
          source: "supplier_doc",
          evidence: `일괄 파일 ${job.sourceName} · ${row.rowIndex + 2}행`,
        });
      }

      const facts = repos.facts.list(project.id);
      const template = getTemplate(project.templateId);
      const photos = repos.photos.list(project.id);
      const blocks = generateDraft({
        project,
        template,
        photos,
        facts,
        factCandidates: facts.filter((fact) => fact.status !== "approved"),
        brandKit: null,
        approvedName: row.payload.name ?? null,
      });
      repos.blocks.replaceAll(
        project.id,
        blocks.map((block, index) => ({ ...block, id: `${project.id}-b${index}`, projectId: project.id })),
      );

      repos.batch.updateRow(row.id, { status: "succeeded", projectId: project.id, error: null });
      processed.push(row.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "행을 처리하지 못했습니다.";
      if (createdProjectId) {
        // 중간에 실패한 행이 반쪽 프로젝트를 남기지 않게 정리한다.
        repos.projects.remove(createdProjectId);
        await storage.removeProject(createdProjectId);
      }
      repos.batch.updateRow(row.id, { status: "failed", error: message });
      errors.push({ rowId: row.id, rowIndex: row.rowIndex, message });
    }
  }

  const after = repos.batch.listRows(jobId);
  const done = after.filter((row) => row.status === "succeeded").length;
  const failed = after.filter((row) => row.status === "failed").length;
  const pending = after.filter((row) => row.status === "pending" || row.status === "running").length;
  const status: BatchJob["status"] = pending > 0 ? (done + failed > 0 ? "partial" : "draft") : failed > 0 ? "partial" : "completed";
  repos.batch.updateJob(jobId, { rowsDone: done, rowsFailed: failed, status });

  const updatedJob = repos.batch.getJob(jobId) ?? job;
  const updatedRows = repos.batch.listRows(jobId);

  if (pending === 0) {
    const message = failed > 0
      ? `일괄 제작 ${done}건 완료, ${failed}건 실패. 실패 행은 개별 재시도할 수 있습니다.`
      : `일괄 제작 ${done}건이 모두 완료되었습니다.`;
    createNotification(repos, {
      ownerKey: job.ownerKey,
      projectId: null,
      kind: "batch_completed",
      title: "일괄 제작 완료",
      body: `${job.name}: ${message}`,
      link: `/batch?job=${jobId}`,
    });
    void dispatchWebhookEvent(repos, job.ownerKey, "batch.completed", {
      jobId,
      name: job.name,
      rowsDone: done,
      rowsFailed: failed,
    });
  }

  return {
    job: updatedJob,
    rows: updatedRows,
    processed,
    remaining: pending,
    errors,
  };
}

export function batchDetail(repos: Repositories, ownerKey: string, jobId: string) {
  const job = repos.batch.getJob(jobId);
  if (!job || job.ownerKey !== ownerKey) throw notFound("일괄 작업을 찾지 못했습니다.");
  const rows = repos.batch.listRows(jobId);
  return { job, rows, issues: validateBatchRows(rows) };
}

export function batchSummary(repos: Repositories, ownerKey: string) {
  const jobs = repos.batch.listJobs(ownerKey);
  return jobs.map((job) => {
    const rows = repos.batch.listRows(job.id);
    const issues = validateBatchRows(rows);
    return {
      ...job,
      pending: rows.filter((row) => row.status === "pending").length,
      failed: rows.filter((row) => row.status === "failed").length,
      duplicates: issues.filter((issue) => issue.code === "duplicate_sku").length,
      missingPhotos: issues.filter((issue) => issue.code === "missing_photo").length,
    };
  });
}

export function projectBundleForRow(repos: Repositories, ownerKey: string, rowId: string) {
  const row = repos.batch.getRow(rowId);
  if (!row || !row.projectId) throw unprocessable("이 행은 아직 프로젝트가 없습니다.");
  const project = repos.projects.get(row.projectId);
  if (!project || project.ownerKey !== ownerKey) throw notFound("프로젝트를 찾지 못했습니다.");
  const bundle = loadBundle(repos, project);
  return { row, bundle };
}
