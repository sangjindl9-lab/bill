"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import {
  BATCH_FIELD_LABEL,
  BATCH_REQUIRED_FIELDS,
  type BatchField,
  type BatchJob,
  type BatchRow,
  type BatchValidationIssue,
} from "@/lib/domain/phase23";

type JobSummary = BatchJob & { pending: number; failed: number; duplicates: number; missingPhotos: number };

const JOB_STATUS_LABEL: Record<BatchJob["status"], string> = {
  draft: "준비",
  running: "처리 중",
  completed: "완료",
  partial: "일부 실패",
};

const STATUS_LABEL: Record<BatchRow["status"], string> = {
  pending: "대기",
  running: "처리 중",
  succeeded: "완료",
  failed: "실패",
  skipped: "건너뜀",
};

export default function BatchPage() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ job: BatchJob; rows: BatchRow[]; issues: BatchValidationIssue[] } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const data = await apiFetch<{ jobs: JobSummary[] }>("/api/batch");
      setJobs(data.jobs);
      if (!jobId && data.jobs[0]) setJobId(data.jobs[0].id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "일괄 작업 목록을 불러오지 못했습니다.");
    }
  }, [jobId]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const data = await apiFetch<{ job: BatchJob; rows: BatchRow[]; issues: BatchValidationIssue[] }>(`/api/batch/${id}`);
      setDetail(data);
      setSelected(new Set());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "일괄 작업을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    if (jobId) void loadDetail(jobId);
  }, [jobId, loadDetail]);

  useEffect(() => {
    const fromQuery = new URLSearchParams(window.location.search).get("job");
    if (fromQuery) setJobId(fromQuery);
  }, []);

  async function createJob() {
    if (!file) {
      setError(".csv 또는 .xlsx 파일을 먼저 선택해 주세요.");
      return;
    }
    setBusy("create");
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("name", name);
      for (const photo of photos) form.append("photos", photo);
      const data = await apiFetch<{ job: BatchJob }>("/api/batch", { method: "POST", body: form });
      setJobId(data.job.id);
      setFile(null);
      setPhotos([]);
      setName("");
      await loadJobs();
      await loadDetail(data.job.id);
      setNotice("일괄 작업을 만들었습니다. 실행할 행을 선택하세요.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "일괄 작업을 만들지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function run(rowIds: string[] | null) {
    if (!jobId) return;
    setBusy("run");
    setError(null);
    try {
      const result = await apiFetch<{
        job: BatchJob;
        rows: BatchRow[];
        processed: string[];
        remaining: number;
        errors: { rowIndex: number; message: string }[];
      }>(`/api/batch/${jobId}/run`, { method: "POST", body: JSON.stringify({ rowIds }) });
      setDetail({ job: result.job, rows: result.rows, issues: [] });
      await loadJobs();
      await loadDetail(jobId);
      setNotice(
        result.errors.length > 0
          ? `${result.processed.length}건 완료, ${result.errors.length}건 실패. 남은 행 ${result.remaining}건.`
          : `${result.processed.length}건을 처리했습니다. 남은 행 ${result.remaining}건.`,
      );
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "행을 실행하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  const runnableIds = useMemo(
    () => (detail?.rows ?? []).filter((row) => row.status === "pending" || row.status === "failed").map((row) => row.id),
    [detail],
  );
  const pendingCount = (detail?.rows ?? []).filter((row) => row.status === "pending").length;
  const issuesByRow = useMemo(() => {
    const map = new Map<number, BatchValidationIssue[]>();
    for (const issue of detail?.issues ?? []) {
      map.set(issue.rowIndex, [...(map.get(issue.rowIndex) ?? []), issue]);
    }
    return map;
  }, [detail]);

  return (
    <div className="stack" data-testid="batch-page">
      <div className="page-head">
        <div>
          <h1>엑셀·CSV 일괄 제작</h1>
          <p className="muted">
            표 파일과 SKU 이름의 사진을 올리면 행마다 프로젝트를 만듭니다. 열 연결은 자동으로 추정하며, 실행 전에 중복 SKU·필수값·사진
            누락을 검사합니다.
          </p>
          <p className="small muted" style={{ marginBottom: 0 }}>
            일괄 제작은 <strong>유료 요금제</strong>에서만 실행됩니다(무료 체험은 1건). 이번 달 남은 건수보다 많은 행은 실행되지 않습니다.
          </p>
        </div>
      </div>

      {error && <div className="notice notice-danger" data-testid="batch-error">{error}</div>}
      {notice && <div className="notice notice-ok" data-testid="batch-notice">{notice}</div>}

      <section className="card stack">
        <h2 style={{ margin: 0 }}>1. 파일 올리기</h2>
        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            <span>표 파일 (.csv / .xlsx)</span>
            <input type="file" accept=".csv,.xlsx,.tsv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} data-testid="batch-file" />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>SKU 사진 (여러 장, 파일명 = SKU)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(event) => setPhotos(Array.from(event.target.files ?? []))}
              data-testid="batch-photos"
            />
          </label>
        </div>
        <label className="field">
          <span>작업 이름 (선택)</span>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="예: 2026 봄 텀블러 20종" data-testid="batch-name" />
        </label>
        <div className="row">
          <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void createJob()} data-testid="batch-create">
            {busy === "create" ? "읽는 중…" : "일괄 작업 만들기"}
          </button>
          <span className="small muted">CSV 는 UTF-8/EUC-KR, xlsx 는 첫 워크시트를 읽습니다. 한 번에 200행까지.</span>
        </div>
      </section>

      {jobs.length > 0 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>작업 목록</h2>
          <div className="stack" data-testid="batch-jobs">
            {jobs.map((job) => (
              <button
                type="button"
                key={job.id}
                className={`side-item ${job.id === jobId ? "active" : ""}`}
                onClick={() => setJobId(job.id)}
                data-testid={`batch-job-${job.id}`}
              >
                <span>
                  {job.name} · {job.rowsTotal}행 · 완료 {job.rowsDone} / 실패 {job.rowsFailed}
                  <br />
                  <span className="muted small">{formatDate(job.createdAt)} · 대기 {job.pending}</span>
                </span>
                <span className={`chip ${job.status === "completed" ? "chip-approved" : job.status === "partial" ? "chip-warn" : "chip-draft"}`}>
                  {JOB_STATUS_LABEL[job.status] ?? job.status}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {detail && (
        <>
          <section className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>2. 열 연결 미리보기</h2>
              <span className="small muted">자동 추정 · 바꾸려면 표 머리글을 맞춰 다시 올려 주세요</span>
            </div>
            <div className="stack" data-testid="batch-mapping">
              {Object.entries(detail.job.mapping).map(([header, field]) => (
                <div className="row between" key={header}>
                  <span>{header}</span>
                  <span className={`chip ${field ? "chip-approved" : "chip-draft"}`}>
                    {field ? BATCH_FIELD_LABEL[field as BatchField] : "사용 안 함"}
                  </span>
                </div>
              ))}
            </div>
            <p className="small muted">
              필수값: {BATCH_REQUIRED_FIELDS.map((field) => BATCH_FIELD_LABEL[field]).join(" · ")} · 사진 파일 이름은 SKU 와 같게(예:{" "}
              <code>TS-001.jpg</code>) 올리면 행과 자동으로 연결됩니다.
            </p>
          </section>

          <section className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>3. 행 실행</h2>
              <span className="small muted" data-testid="batch-summary">
                전체 {detail.rows.length} · 완료 {detail.rows.filter((row) => row.status === "succeeded").length} · 실패{" "}
                {detail.rows.filter((row) => row.status === "failed").length} · 대기 {pendingCount}
              </span>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy !== null || selected.size === 0}
                onClick={() => void run(Array.from(selected))}
                data-testid="batch-run-selected"
              >
                선택 {selected.size}행 실행
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy !== null || runnableIds.length === 0}
                onClick={() => void run(null)}
                data-testid="batch-run-next"
              >
                다음 4행 실행
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy !== null || selected.size !== 1}
                onClick={() => {
                  const first = detail.rows.find((row) => selected.has(row.id) && row.status === "failed");
                  if (first) void run([first.id]);
                }}
                data-testid="batch-retry-selected"
              >
                선택 실패 행 재시도
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={runnableIds.length === 0}
                onClick={() => setSelected(new Set(runnableIds))}
              >
                실행 가능 행 전체 선택
              </button>
            </div>

            {detail.issues.length > 0 && (
              <div className="notice notice-warn small" data-testid="batch-issues">
                <strong>검사 결과 {detail.issues.length}건</strong>
                <ul>
                  {detail.issues.slice(0, 12).map((issue, index) => (
                    <li key={`${issue.rowIndex}-${issue.code}-${index}`}>
                      {issue.rowIndex + 2}행 · {issue.sku || "(SKU 없음)"}: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="stack" data-testid="batch-rows">
              {detail.rows.map((row) => (
                <div className="output-item" key={row.id}>
                  <label className="checkbox" style={{ alignItems: "flex-start", gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={selected.has(row.id)}
                      disabled={row.status === "succeeded" || row.status === "running"}
                      onChange={(event) => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(row.id);
                        else next.delete(row.id);
                        setSelected(next);
                      }}
                    />
                    <span>
                      <strong>{row.rowIndex + 2}행</strong> {row.sku || "(SKU 없음)"} · {row.name || "(상품명 없음)"}
                      <br />
                      <span className="muted small">
                        사진 {row.photoRefs.length}장 · 시도 {row.attempts}회 {row.error ? `· ${row.error}` : ""}
                      </span>
                      {issuesByRow.get(row.rowIndex)?.length ? (
                        <span className="small" style={{ color: "#a4412b" }}>
                          {" "}
                          · {issuesByRow.get(row.rowIndex)?.[0]?.message}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`chip ${row.status === "succeeded" ? "chip-approved" : row.status === "failed" ? "chip-block" : "chip-draft"}`}>
                      {STATUS_LABEL[row.status]}
                    </span>
                    {row.projectId && (
                      <a className="btn btn-small" href={`/projects/${row.projectId}`} data-testid={`batch-open-${row.rowIndex}`}>
                        프로젝트 열기
                      </a>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
