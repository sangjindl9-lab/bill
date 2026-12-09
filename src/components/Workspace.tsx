"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, formatDate } from "@/lib/client/api";
import { PROJECT_STATUS_LABEL, type Project } from "@/lib/domain/types";

type ProjectRow = Project & { photoCount: number; coverUrl: string | null };

interface PlanResponse {
  currentPlan: { id: string; name: string; tagline: string; monthlyProjects: number };
  usage: {
    month: string;
    projects: number;
    limit: number;
    remaining: number;
    percent: number;
    outputs: number;
    batchRows: number;
  };
  creditRules: string[];
}

const STATUS_CLASS: Record<Project["status"], string> = {
  draft: "chip chip-draft",
  needs_review: "chip chip-review",
  approved: "chip chip-approved",
  downloaded: "chip chip-downloaded",
};

const QUICK_STEPS = [
  { title: "사진 1장 올리기", body: "새 상품에서 사진을 올리고 템플릿·판매처를 고릅니다." },
  { title: "AI 생성 확인", body: "착용컷·카피·구성·FAQ 초안을 확인합니다." },
  { title: "AI 명령 또는 직접 편집", body: "말 한마디로 고치거나 클릭·더블클릭으로 다듬습니다." },
  { title: "판매처 규격으로 내보내기", body: "쿠팡·스마트스토어 규격과 썸네일을 받습니다." },
];

export default function Workspace() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    try {
      const [projectData, planData, auth] = await Promise.all([
        apiFetch<{ projects: ProjectRow[] }>("/api/projects"),
        apiFetch<PlanResponse>("/api/plans"),
        apiFetch<{ user: unknown | null }>("/api/auth/me").catch(() => ({ user: null })),
      ]);
      setProjects(projectData.projects);
      setPlan(planData);
      setSignedIn(Boolean(auth.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : "작업실을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadSample() {
    setLoadingSample(true);
    setError(null);
    try {
      const data = await apiFetch<{ project: { id: string } }>("/api/sample", { method: "POST" });
      window.location.href = `/projects/${data.project.id}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "샘플을 만들지 못했습니다.");
      setLoadingSample(false);
    }
  }

  const remaining = plan?.usage.remaining ?? null;
  const limit = plan?.usage.limit ?? null;
  const used = plan?.usage.projects ?? 0;
  const percent = plan?.usage.percent ?? 0;

  return (
    <div className="ws" data-testid="workspace">
      <div className="ws-head">
        <div>
          <h1>작업실</h1>
          <p>사진 1장으로 새 상품을 시작하고, 만든 상세페이지를 이어서 고칩니다.</p>
        </div>
        <div className="row">
          {signedIn !== false && (
            <button type="button" className="btn" onClick={() => void loadSample()} disabled={loadingSample} data-testid="load-sample">
              {loadingSample ? "샘플 만드는 중…" : "샘플 상품 불러오기"}
            </button>
          )}
          <a className="btn btn-primary" href="/new" data-testid="new-project-link">
            새 상품 만들기
          </a>
        </div>
      </div>

      {error && <div className="notice notice-danger">{error}</div>}

      <div className="ws-top">
        <section className="ws-credit" data-testid="workspace-credit-card">
          <div className="ws-credit-top">
            <span className="ws-credit-label">
              <span aria-hidden="true">🪙</span> 이번 달 크레딧
            </span>
            <span className="ws-plan">{plan ? `${plan.currentPlan.name} 플랜` : "플랜 확인 중"}</span>
          </div>

          <div className="ws-remaining">
            <strong data-testid="workspace-remaining">{remaining === null ? "–" : remaining}</strong>
            <span>건 남음{limit !== null ? ` · 이번 달 ${limit}건 중 ${used}건 사용` : ""}</span>
          </div>

          <div className="ws-progress" aria-label="크레딧 사용률">
            <span style={{ width: `${percent}%` }} />
          </div>

          <div className="ws-credit-meta">
            <span>
              이번 달 출력물 <b>{plan?.usage.outputs ?? 0}개</b>
            </span>
            <span>
              일괄 완료 <b>{plan?.usage.batchRows ?? 0}행</b>
            </span>
            <span>
              <b>수정은 0코인</b> · AI 이미지·GIF만 1건
            </span>
          </div>

          <div className="ws-credit-actions">
            <a className="btn btn-primary btn-small" href="/plans" data-testid="workspace-plans-link">
              요금제 · 충전
            </a>
            <a className="btn btn-outline btn-small" href="/plans">
              크레딧·요금제 안내
            </a>
          </div>
        </section>

        <section className="ws-guide" data-testid="workspace-guide">
          <div className="ws-guide-head">
            <h2>3분 사용 설명서</h2>
            <span>QUICK START</span>
          </div>
          <div className="ws-steps">
            {QUICK_STEPS.map((step, index) => (
              <div className="ws-step" key={step.title}>
                <b>{index + 1}</b>
                <div>
                  <strong>{step.title}</strong>
                  <span>{step.body}</span>
                </div>
              </div>
            ))}
          </div>
          <a className="ws-guide-link" href="/guide" data-testid="workspace-guide-link">
            전체 설명서 보기 →
          </a>
        </section>
      </div>

      <div className="ws-tools">
        <a className="ws-tool" href="/batch">
          📦 일괄 제작
        </a>
        <a className="ws-tool" href="/team">
          👥 팀·권한
        </a>
        <a className="ws-tool" href="/integrations">
          🔔 연동·웹훅
        </a>
        <a className="ws-tool" href="/settings/brand">
          🎨 브랜드 키트
        </a>
        <a className="ws-tool" href="/settings/ai">
          ⚙️ AI 설정·사용량
        </a>
        <a className="ws-tool" href="/guide">
          📖 사용 설명서
        </a>
      </div>

      <section>
        <div className="ws-projects-head">
          <h2>
            내 상품
            <span className="count">{projects === null ? "" : `${projects.length}개`}</span>
          </h2>
          <a className="btn btn-small" href="/new">
            + 새 상품
          </a>
        </div>

        {projects === null && (
          <div className="ws-grid">
            <div className="ws-skeleton" />
            <div className="ws-skeleton" />
            <div className="ws-skeleton" />
          </div>
        )}

        {projects !== null && projects.length === 0 && (
          <div className="ws-empty" data-testid="empty-state">
            <span className="ico" aria-hidden="true">
              🖼
            </span>
            {signedIn === false ? (
              <>
                <h3>로그인하고 무료 1건 체험</h3>
                <p>이메일 인증 또는 Google 로그인 후 무료 1건 체험을 시작할 수 있습니다. 무료 체험은 미리보기·편집 전용이고, 내보내기·다운로드는 유료 요금제에서 열립니다.</p>
                <div className="row" style={{ justifyContent: "center", marginTop: 6 }}>
                  <a className="btn btn-primary" href="/login?next=/new" data-testid="workspace-login">
                    로그인하고 시작하기
                  </a>
                  <a className="btn" href="/plans">
                    요금제 보기
                  </a>
                </div>
              </>
            ) : (
              <>
                <h3>아직 만든 상품이 없습니다</h3>
                <p>사진 한 장으로 시작해 보세요. 업로드만으로는 유료 AI가 호출되지 않고, 무료 체험 1건으로 완성까지 해 볼 수 있습니다.</p>
                <div className="row" style={{ justifyContent: "center", marginTop: 6 }}>
                  <a className="btn btn-primary" href="/new">
                    첫 상품 올리기
                  </a>
                  <button type="button" className="btn" onClick={() => void loadSample()} disabled={loadingSample}>
                    샘플로 둘러보기
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {projects !== null && projects.length > 0 && (
          <div className="ws-grid" data-testid="project-list">
            {projects.map((project) => (
              <article className="ws-card" key={project.id} data-testid={`project-card-${project.id}`}>
                <a className="ws-thumb" href={`/projects/${project.id}`} aria-label={`${project.title} 열기`}>
                  <span className={`status ${STATUS_CLASS[project.status]}`}>{PROJECT_STATUS_LABEL[project.status]}</span>
                  {project.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={project.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <span className="placeholder" aria-hidden="true">
                      🖼
                    </span>
                  )}
                </a>
                <div className="ws-card-body">
                  <h3>
                    <a href={`/projects/${project.id}`}>{project.title}</a>
                  </h3>
                  <div className="ws-card-meta">
                    <span>사진 {project.photoCount}장</span>
                    <span>·</span>
                    <span>수정 {formatDate(project.updatedAt)}</span>
                  </div>
                  <div className="ws-card-actions">
                    <a className="btn btn-primary btn-small" href={`/projects/${project.id}`}>
                      편집
                    </a>
                    <a className="btn btn-small" href={`/projects/${project.id}#preview`}>
                      미리보기
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
