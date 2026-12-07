"use client";

import { useEffect, useState } from "react";
import { apiFetch, formatDate } from "@/lib/client/api";
import { PROJECT_STATUS_LABEL, type Project } from "@/lib/domain/types";

type ProjectRow = Project & { photoCount: number };

const STATUS_CLASS: Record<Project["status"], string> = {
  draft: "chip chip-draft",
  needs_review: "chip chip-review",
  approved: "chip chip-approved",
  downloaded: "chip chip-downloaded",
};

export default function ProjectList() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ projects: ProjectRow[] }>("/api/projects")
      .then((data) => setProjects(data.projects))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) {
    return <div className="notice notice-danger">목록을 불러오지 못했습니다: {error}</div>;
  }

  return (
    <div data-testid="project-list">
      <div className="page-head">
        <div>
          <h1>프로젝트</h1>
          <p className="muted">사진 1~2장으로 상세페이지 초안을 만들고, 사실을 확인한 뒤 판매용 파일로 내려받습니다.</p>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try {
                const data = await apiFetch<{ project: { id: string } }>("/api/sample", { method: "POST" });
                window.location.href = `/projects/${data.project.id}`;
              } catch (err) {
                setError(err instanceof Error ? err.message : "샘플을 만들지 못했습니다.");
              }
            }}
            data-testid="load-sample"
          >
            샘플 상품 불러오기
          </button>
          <a className="btn btn-primary" href="/new" data-testid="new-project-link">
            새 상품 만들기
          </a>
        </div>
      </div>

      {projects === null && <p className="muted">불러오는 중…</p>}

      {projects !== null && projects.length === 0 && (
        <div className="empty" data-testid="empty-state">
          <p>아직 프로젝트가 없습니다.</p>
          <p className="muted">사진 한 장으로 시작해 보세요. 업로드만으로는 유료 AI가 호출되지 않습니다.</p>
          <a className="btn btn-primary" href="/new">
            첫 상품 올리기
          </a>
        </div>
      )}

      <div className="project-grid">
        {(projects ?? []).map((project) => (
          <article className="project-card" key={project.id} data-testid={`project-card-${project.id}`}>
            <div className="row between">
              <h3>
                <a href={`/projects/${project.id}`}>{project.title}</a>
              </h3>
              <span className={STATUS_CLASS[project.status]}>{PROJECT_STATUS_LABEL[project.status]}</span>
            </div>
            <div className="meta-line">
              <span>사진 {project.photoCount}장</span>
              <span>·</span>
              <span>{formatDate(project.updatedAt)}</span>
            </div>
            <div className="row">
              <a className="btn btn-small" href={`/projects/${project.id}`}>
                열기
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
