"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { ProjectBundle } from "@/lib/domain/types";
import { buildCategoryPlan } from "@/lib/domain/productCategory";

type StepId = "analyze" | "copy" | "hero" | "usage" | "detail" | "extra";

interface StepState {
  status: "pending" | "running" | "done" | "failed" | "skipped";
  provider?: string;
  model?: string;
  error?: string;
  ms?: number;
  note?: string;
  attempts?: { provider: string; model: string; ok: boolean; ms: number; error?: string }[];
}

interface GenerationState {
  version: 1;
  steps: Record<StepId, StepState>;
  imageIds: Partial<Record<string, string>>;
  warnings: string[];
  finishedAt?: string;
}

interface Analysis {
  productNameKo: string;
  category: string;
  productType: string;
  wearable: boolean;
  categoryKey?: "fashion" | "automotive" | "electronics" | "health" | "beauty" | "home" | "other" | null;
  mainProduct: string;
  colors: string[];
  materials: string[];
  details: string[];
  styleKeywords: string[];
  targetCustomer: string;
  usageScenes: string[];
  sellingPoints: string[];
  cautions: string[];
  sizeHint: string;
  subjectType: "fashion" | "living" | "digital" | "other";
  notes: string[];
}

interface Availability {
  vision: boolean;
  image: boolean;
  mock: boolean;
  providerOrder: string[];
  textModels: { gemini: string; openai: string };
  imageModels: { gemini: string; openai: string };
  monthlyBudgetKrw: number;
}

const STEPS: { id: StepId; no: number; title: string; hint: string; credit: number }[] = [
  { id: "analyze", no: 1, title: "사진 분석", hint: "제품 종류·색·소재·디테일·타깃 고객 파악", credit: 0 },
  { id: "copy", no: 2, title: "세일즈 카피 · 구성", hint: "헤드라인·후킹·특장점·스펙·FAQ", credit: 0 },
  { id: "hero", no: 3, title: "메인 사용·착용컷", hint: "제품이 실제로 쓰이는 대표 장면", credit: 1 },
  { id: "usage", no: 4, title: "상황 연출컷", hint: "다른 장소·각도에서 쓰는 두 번째 장면", credit: 1 },
  { id: "detail", no: 5, title: "디테일 클로즈업컷", hint: "원본을 확대 크롭해 만드는 접사 컷", credit: 1 },
  { id: "extra", no: 6, title: "추가 연출컷", hint: "패키지·구성·탑뷰 등 네 번째로 다른 장면", credit: 1 },
];

const STATUS_LABEL: Record<string, string> = {
  pending: "대기",
  running: "진행 중",
  done: "완료",
  failed: "실패",
  skipped: "건너뜀",
};

export default function GeneratePanel({
  projectId,
  bundle,
  busy,
  setBusy,
  onBundle,
  notify,
  autoStart,
}: {
  projectId: string;
  bundle: ProjectBundle;
  busy: string | null;
  setBusy: (value: string | null) => void;
  onBundle: (bundle: ProjectBundle) => void;
  notify: (message: string, error?: boolean) => void;
  autoStart: boolean;
}) {
  const [generation, setGeneration] = useState<GenerationState | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StepId | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const startedAuto = useRef(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ generation: GenerationState; analysis: Analysis | null; availability: Availability }>(
        `/api/projects/${projectId}/generate`,
      );
      setGeneration(data.generation);
      setAnalysis(data.analysis);
      setAvailability(data.availability);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "생성 상태를 불러오지 못했습니다.");
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeStep) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [activeStep]);

  const runStep = useCallback(
    async (step: StepId) => {
      setActiveStep(step);
      setBusy(`generate-${step}`);
      setError(null);
      try {
        const response = await apiFetch<{ bundle: ProjectBundle; generation: GenerationState; provider?: string; warnings?: string[] }>(
          `/api/projects/${projectId}/generate`,
          { method: "POST", body: JSON.stringify({ step, idempotencyKey: `${step}-${Date.now()}` }) },
        );
        onBundle(response.bundle);
        if (response.generation) setGeneration(response.generation);
        return true;
      } catch (err) {
        const message = err instanceof ApiError ? err.message : "생성에 실패했습니다.";
        setError(`${STEPS.find((item) => item.id === step)?.title ?? step}: ${message}`);
        await load();
        return false;
      } finally {
        setActiveStep(null);
        setBusy(null);
      }
    },
    [projectId, onBundle, setBusy, load],
  );

  const runAll = useCallback(
    async (steps?: StepId[]) => {
      const target = steps ?? STEPS.map((step) => step.id);
      const failed: string[] = [];
      for (const step of target) {
        const ok = await runStep(step);
        if (!ok) failed.push(STEPS.find((item) => item.id === step)?.title ?? step);
        if (!ok && (step === "analyze" || step === "copy")) break;
      }
      await load();
      if (failed.length > 0) {
        notify(
          `일부 단계가 실패했습니다: ${failed.join(", ")}. 성공한 컷으로 페이지는 완성됐고, 위 단계의 ‘다시’로 마저 만들 수 있습니다.`,
          true,
        );
      } else {
        notify("AI 상세페이지를 만들었습니다. 미리보기에서 확인하세요.");
      }
    },
    [runStep, load, notify],
  );

  const isRunning = activeStep !== null;
  const ready = Boolean(availability?.vision && availability?.image);
  const allDone = useMemo(
    () => STEPS.every((step) => generation?.steps?.[step.id]?.status === "done"),
    [generation],
  );

  useEffect(() => {
    if (!autoStart || startedAuto.current) return;
    if (!availability || !ready) return;
    const alreadyStarted = STEPS.some((step) => {
      const status = generation?.steps?.[step.id]?.status;
      return status === "done" || status === "running";
    });
    if (alreadyStarted) return;
    startedAuto.current = true;
    void runAll();
  }, [autoStart, availability, ready, generation, runAll]);

  return (
    <div className="stack" data-testid="generate-panel">
      <div className="card stack" style={{ padding: 16 }}>
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div>
            <h2 style={{ margin: 0 }}>AI 상세페이지 만들기</h2>
            <p className="small muted" style={{ marginTop: 6 }}>
              올린 상품 사진만으로 착용·연출·디테일 컷과 판매용 카피를 만들어요.
            </p>
          </div>
          <span className={`chip ${allDone ? "chip-approved" : "chip-draft"}`} data-testid="generate-progress">
            {STEPS.filter((step) => generation?.steps?.[step.id]?.status === "done").length}/{STEPS.length} 완료
          </span>
        </div>

        {availability && !ready && (
          <div className="notice notice-warn small" data-testid="generate-unavailable">
            AI 생성이 꺼져 있습니다. {availability.vision ? "" : "사진 분석 키(GEMINI_API_KEY/OPENAI_API_KEY) "}
            {availability.image ? "" : "이미지 생성 키(NDP_IMAGE_PROVIDER 확인) "}
            를 서버 환경변수에 설정하면 사진 1장으로 자동 생성됩니다. 지금은 아래 ‘직접 편집’으로도 페이지를 만들 수 있습니다.
          </div>
        )}

        {availability && ready && (
          <p className="small muted" data-testid="generate-provider">
            카피·분석 {availability.providerOrder.join(" → ") || "테스트 모드"} 자동 · 이미지{" "}
            {availability.providerOrder.join(" → ") || "테스트 모드"} 자동
          </p>
        )}

        {availability?.mock && (
          <div className="notice notice-warn small" data-testid="generate-mock">
            테스트 모드입니다. 실제 AI 대신 고정된 예시 결과로 동작하며 외부 호출·비용이 없습니다.
          </div>
        )}

        <div className="stack" style={{ gap: 8 }}>
          {STEPS.map((step) => {
            const state = generation?.steps?.[step.id] ?? { status: "pending" };
            const running = activeStep === step.id || state.status === "running";
            return (
              <div
                className="row between"
                key={step.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: running ? "#f8fafc" : state.status === "done" ? "#eff6ff" : "#f8fafc",
                  gap: 10,
                }}
                data-testid={`generate-step-${step.id}`}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <strong className="small">{step.no}. {step.title}</strong>
                    <span className="small muted" data-testid={`generate-status-${step.id}`}>
                      {running ? `진행 중 ${elapsed}초` : STATUS_LABEL[state.status] ?? state.status}
                    </span>
                  </div>
                  <div className="small muted" style={{ marginTop: 2 }}>
                    {state.status === "failed" && state.error ? state.error.slice(0, 160) : step.hint}
                  </div>
                  {state.provider && state.status === "done" && (
                    <div className="small muted" style={{ marginTop: 2 }}>
                      {state.provider} · {Math.round((state.ms ?? 0) / 100) / 10}초
                    </div>
                  )}
                  {state.note && state.status === "done" && (
                    <div className="small muted" style={{ marginTop: 2 }}>
                      {state.note.slice(0, 120)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={isRunning || !ready || busy !== null}
                  onClick={() => void runStep(step.id)}
                  data-testid={`generate-rerun-${step.id}`}
                >
                  {state.status === "done" ? "다시" : "실행"}
                  {step.credit > 0 && (
                    <span className="small" style={{ display: "block", marginTop: 2, color: "#64748b" }}>
                      {step.credit}크레딧
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={isRunning || !ready || busy !== null}
            onClick={() => void runAll()}
            data-testid="generate-all"
          >
            {isRunning ? `만드는 중… ${elapsed}초` : allDone ? "전체 다시 만들기" : "AI 상세페이지 자동 생성"}
          </button>
          <button type="button" className="btn" onClick={() => void load()} disabled={isRunning} data-testid="generate-refresh">
            상태 새로고침
          </button>
        </div>

        {isRunning && (
          <p className="small muted" data-testid="generate-running-hint">
            이미지 한 장은 보통 30초 안팎 걸립니다. 창을 닫아도 서버에서 계속 진행돼요.
          </p>
        )}

        {error && (
          <div className="notice notice-danger small" data-testid="generate-error" role="alert">
            {error}
          </div>
        )}

        {generation?.warnings?.length ? (
          <div className="notice notice-info small">
            {generation.warnings.slice(0, 4).map((warning) => (
              <div key={warning}>{warning}</div>
            ))}
          </div>
        ) : null}
      </div>

      {analysis && (
        <div className="card stack" style={{ padding: 16 }} data-testid="generate-analysis">
          <h3 style={{ margin: 0 }}>사진에서 읽은 상품</h3>
          <div className="small">
            <div>
              <strong>{analysis.productNameKo}</strong>
            </div>
            <div className="muted">
              {analysis.category} · {analysis.productType} · {buildCategoryPlan(analysis).categoryLabel}
            </div>
            {analysis.colors.length > 0 && <div className="muted">색상: {analysis.colors.join(", ")}</div>}
            {analysis.materials.length > 0 && <div className="muted">겉보기 소재: {analysis.materials.join(", ")}</div>}
            {analysis.targetCustomer && <div className="muted">타깃: {analysis.targetCustomer}</div>}
            {analysis.sellingPoints.length > 0 && <div className="muted">특징: {analysis.sellingPoints.join(" · ")}</div>}
          </div>
          <p className="small muted">
            사진에서 확인되지 않은 수치·인증은 만들지 않았습니다. 판매 전 ‘사실 카드’에서 실제 정보를 승인하면 스펙표에 반영됩니다.
          </p>
        </div>
      )}
    </div>
  );
}
