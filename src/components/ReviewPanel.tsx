"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch, formatDate } from "@/lib/client/api";
import { BLOCK_LABEL, type ProjectBundle, type ReviewIssue } from "@/lib/domain/types";
import type { ApprovalLog, ReviewComment } from "@/lib/domain/phase23";

interface Props {
  projectId: string;
  bundle: ProjectBundle;
  busy: string | null;
  onAction: (
    action: "submit" | "approve" | "reject" | "dismiss" | "version",
    extra?: Record<string, unknown>,
  ) => void;
  onRestore: (versionId: string) => void;
  onJump: (issue: ReviewIssue) => void;
  onRefresh: () => void;
}

const ACTION_LABEL: Record<ApprovalLog["action"], string> = {
  submit: "검수 요청",
  approve: "승인",
  reject: "반려",
  role_change: "역할 변경",
  publish: "게시",
  rollback: "복원",
  payment_refund: "환불 처리",
  payment_cancel: "주문 취소",
};

const CODE_LABEL: Record<ReviewIssue["code"], string> = {
  missing_required_fact: "필수 정보 누락",
  fact_conflict: "사실 충돌",
  unapproved_fact_used: "미승인 사실 사용",
  unapproved_claim: "근거 없는 주장",
  placeholder_text: "확인 필요 문구",
  photo_quality: "사진 품질",
  recheck_needed: "재검수 필요",
  missing_photo: "사진 누락",
  banned_word: "금칙어",
  candidate_fact: "확인 후보",
};

function summariseDiff(
  version: ProjectBundle["versions"][number],
  bundle: ProjectBundle,
): { facts: string[]; blocks: string[] } {
  const facts: string[] = [];
  for (const fact of bundle.facts) {
    const previous = version.snapshot.facts.find((item) => item.id === fact.id);
    if (!previous) {
      facts.push(`${fact.label} 추가: ${fact.value}`);
      continue;
    }
    if (previous.value !== fact.value) {
      facts.push(`${fact.label}: ${previous.value} → ${fact.value}`);
    } else if (previous.status !== fact.status) {
      facts.push(`${fact.label}: 상태 ${previous.status} → ${fact.status}`);
    }
  }
  const blocks: string[] = [];
  for (const block of bundle.blocks) {
    const previous = version.snapshot.blocks.find((item) => item.id === block.id);
    if (!previous) blocks.push(`${BLOCK_LABEL[block.type]} 블록 추가`);
    else if (JSON.stringify(previous.data) !== JSON.stringify(block.data)) {
      blocks.push(`${BLOCK_LABEL[block.type]} 내용 변경`);
    }
  }
  return { facts, blocks };
}

export default function ReviewPanel({ projectId, bundle, busy, onAction, onRestore, onJump, onRefresh }: Props) {
  const [versionName, setVersionName] = useState("");
  const [compareId, setCompareId] = useState<string | null>(null);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [logs, setLogs] = useState<ApprovalLog[]>([]);
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiFetch<{ comments: ReviewComment[]; logs: ApprovalLog[] }>(
        `/api/projects/${projectId}/comments`,
      );
      setComments(data.comments);
      setLogs(data.logs);
    } catch {
      // 의견·이력은 보조 정보이므로 실패해도 검수판은 그대로 쓴다.
    }
  }, [projectId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, bundle.project.status, bundle.project.updatedAt]);

  async function submitComment() {
    if (comment.trim().length === 0) return;
    setCommentError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: comment.trim() }),
      });
      // 의견은 반려 사유로도 쓰이므로 지우지 않는다.
      await loadHistory();
      onRefresh();
    } catch (error) {
      setCommentError(error instanceof ApiError ? error.message : "의견을 남기지 못했습니다.");
    }
  }
  const { review } = bundle;
  const blockingIssues = review.issues.filter((issue) => issue.severity === "block");
  const warningIssues = review.issues.filter((issue) => issue.severity === "warn");

  function renderIssue(issue: ReviewIssue) {
    const dismissed = review.dismissed.includes(issue.key) && issue.severity === "warn";
    return (
      <div className={`issue ${issue.severity}`} key={issue.key} data-testid={`issue-${issue.code}`}>
        <div className="issue-head">
          <strong>{CODE_LABEL[issue.code]}</strong>
          <span className={`chip ${issue.severity === "block" ? "chip-block" : "chip-warn"}`}>
            {issue.severity === "block" ? "막음" : dismissed ? "숨김" : "권고"}
          </span>
        </div>
        <span className="muted">{issue.message}</span>
        <div className="row">
          <button type="button" className="btn btn-small" onClick={() => onJump(issue)}>
            해당 위치로
          </button>
          {issue.severity === "warn" && !dismissed && (
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => onAction("dismiss", { key: issue.key })}
              data-testid={`dismiss-${issue.code}`}
            >
              숨기기
            </button>
          )}
        </div>
      </div>
    );
  }

  const compareVersion = bundle.versions.find((version) => version.id === compareId) ?? null;
  const diff = compareVersion ? summariseDiff(compareVersion, bundle) : null;

  return (
    <div className="stack" data-testid="review-panel">
      <h2 style={{ margin: 0 }}>확인할 정보</h2>

      <div className="row">
        <span className="chip chip-block">막는 항목 {review.blockingCount}</span>
        <span className="chip chip-warn">권고 {review.warningCount}</span>
        <span className={`chip ${review.canApprove ? "chip-approved" : "chip-review"}`}>
          {review.canApprove ? "승인 가능" : "승인 불가"}
        </span>
      </div>

      <div className="row">
        {bundle.project.status === "draft" && (
          <button
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() => onAction("submit")}
            data-testid="review-submit-button"
          >
            검수 요청
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy !== null || !review.canApprove}
          onClick={() => onAction("approve")}
          data-testid="review-approve-button"
        >
          승인
        </button>
        {(bundle.project.status === "needs_review" || bundle.project.status === "approved") && (
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy !== null || comment.trim().length < 5}
            onClick={() => onAction("reject", { comment: comment.trim() })}
            data-testid="review-reject-button"
            title={comment.trim().length < 5 ? "반려 사유를 5자 이상 적어 주세요" : "반려하고 초안으로 되돌립니다"}
          >
            반려
          </button>
        )}
      </div>

      <div className="stack">
        <h3>검수 의견 · 반려 사유</h3>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <input
            type="text"
            placeholder="검수 의견을 적으면 반려 버튼이 열립니다 (5자 이상)"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            data-testid="review-comment-input"
            style={{ flex: 1 }}
          />
          <button
            type="button"
            className="btn btn-small"
            disabled={comment.trim().length === 0}
            onClick={() => void submitComment()}
            data-testid="review-comment-save"
          >
            의견 남기기
          </button>
        </div>
        {commentError && (
          <div className="notice notice-danger small" data-testid="review-comment-error">
            {commentError}
          </div>
        )}
        {comments.length === 0 && <p className="small muted">아직 검수 의견이 없습니다.</p>}
        <div className="stack" data-testid="review-comments">
          {comments.map((item) => (
            <div className="output-item" key={item.id}>
              <span>
                <strong>{item.author}</strong> <span className="muted small">({item.role})</span>
                <br />
                {item.body}
              </span>
              <span className="muted small">{formatDate(item.createdAt)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="stack">
        <h3>승인·반려 이력</h3>
        {logs.length === 0 && <p className="small muted">아직 기록이 없습니다.</p>}
        <div className="stack" data-testid="approval-logs">
          {logs.map((log) => (
            <div className="output-item" key={log.id}>
              <span>
                {ACTION_LABEL[log.action]} · {log.actor}
                <br />
                <span className="muted small">{log.detail ?? ""}</span>
              </span>
              <span className="muted small">{formatDate(log.createdAt)}</span>
            </div>
          ))}
        </div>
      </div>

      {review.blockingCount > 0 && (
        <div className="notice notice-danger small">
          필수 정보 누락·사실 충돌·미승인 주장 · 재검수 항목이 남아 있으면 판매용 출력을 만들 수 없습니다.
        </div>
      )}

      {review.issues.length === 0 && (
        <div className="notice notice-ok small" data-testid="no-issues">
          검수할 항목이 없습니다. 승인 후 판매용 파일을 내려받으세요.
        </div>
      )}

      <div className="stack" data-testid="issue-list">
        <h3>판매용으로 내보내기 전에 해결할 것 ({blockingIssues.length})</h3>
        {blockingIssues.length === 0 && <p className="small muted">막는 항목이 없습니다.</p>}
        {blockingIssues.map((issue) => renderIssue(issue))}
        <h3>참고 ({warningIssues.length})</h3>
        {warningIssues.length === 0 && <p className="small muted">참고할 항목이 없습니다.</p>}
        {warningIssues.map((issue) => renderIssue(issue))}
      </div>

      <div className="stack">
        <h3>버전</h3>
        <div className="row">
          <input
            type="text"
            placeholder="버전 이름 (예: 1차 승인본)"
            value={versionName}
            onChange={(event) => setVersionName(event.target.value)}
            data-testid="version-name"
          />
          <button
            type="button"
            className="btn btn-small"
            disabled={busy !== null}
            onClick={() => {
              onAction("version", { name: versionName });
              setVersionName("");
            }}
            data-testid="create-version"
          >
            버전 만들기
          </button>
        </div>
        {bundle.versions.length === 0 && <p className="small muted">아직 저장된 버전이 없습니다.</p>}
        {bundle.versions.map((version) => (
          <div className="output-item" key={version.id}>
            <span>
              {version.name}
              <br />
              <span className="muted small">{formatDate(version.createdAt)}</span>
            </span>
            <div className="row" style={{ gap: 4 }}>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setCompareId(compareId === version.id ? null : version.id)}
                data-testid={`compare-${version.id}`}
              >
                {compareId === version.id ? "비교 닫기" : "비교"}
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => onRestore(version.id)}
                data-testid={`restore-${version.id}`}
              >
                복구
              </button>
            </div>
          </div>
        ))}

        {compareVersion && diff && (
          <div className="notice notice-info small" data-testid="version-diff">
            <strong>{compareVersion.name}</strong> 와 현재 내용 비교
            {diff.facts.length === 0 && diff.blocks.length === 0 && <div>차이가 없습니다.</div>}
            {diff.facts.length > 0 && (
              <div style={{ marginTop: 6 }}>
                사실: {diff.facts.join(" · ")}
              </div>
            )}
            {diff.blocks.length > 0 && (
              <div style={{ marginTop: 4 }}>블록: {diff.blocks.join(" · ")}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
