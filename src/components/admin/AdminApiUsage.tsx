"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { AiOpsLimits, ProviderTestResult } from "@/lib/domain/adminOps";
import type { ApiUsageView } from "@/lib/services/adminOpsService";
import { compactWon, GroupedBarChart, ShareBars } from "./charts";
import { kindLabel, ms, num, providerLabel, shortDateTime, statusLabel, won } from "./format";

interface Keys {
  openai: { masked: string; source: "env" | "db" | "none" };
  gemini: { masked: string; source: "env" | "db" | "none" };
}

interface Payload {
  settings: AiOpsLimits;
  keys: Keys;
  tests: { openai: ProviderTestResult | null; gemini: ProviderTestResult | null };
  usage: ApiUsageView;
}

const STATUS_OPTIONS = [
  { value: "all", label: "전체 상태" },
  { value: "succeeded", label: "성공" },
  { value: "failed", label: "실패" },
  { value: "budget_exceeded", label: "예산 초과" },
  { value: "unknown_outcome", label: "확인 필요" },
];

export default function AdminApiUsage({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("all");
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [testing, setTesting] = useState<"openai" | "gemini" | null>(null);

  const [form, setForm] = useState({
    enabled: true,
    providerOrder: "auto" as "auto" | "gemini" | "openai",
    fallback: true,
    monthlyBudgetKrw: 0,
    perUserDailyLimit: 0,
    perUserMonthlyLimit: 0,
    openaiKey: "",
    geminiKey: "",
  });

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (provider) params.set("provider", provider);
    if (model) params.set("model", model);
    const next = await apiFetch<Payload>(`/api/admin/api-usage?${params.toString()}`);
    setData(next);
    setForm((current) => ({
      ...current,
      enabled: next.settings.enabled,
      providerOrder: next.settings.providerOrder,
      fallback: next.settings.fallback,
      monthlyBudgetKrw: next.settings.monthlyBudgetKrw,
      perUserDailyLimit: next.settings.perUserDailyLimit,
      perUserMonthlyLimit: next.settings.perUserMonthlyLimit,
      openaiKey: "",
      geminiKey: "",
    }));
  }, [status, provider, model]);

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<{ message: string }>("/api/admin/api-usage", {
        method: "PUT",
        body: JSON.stringify(form),
      });
      setNotice(result.message);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "설정을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function runTest(target: "openai" | "gemini") {
    setTesting(target);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<{ result: ProviderTestResult }>("/api/admin/api-usage/test", {
        method: "POST",
        body: JSON.stringify({ provider: target }),
      });
      setNotice(`${target === "openai" ? "OpenAI" : "Gemini"}: ${result.result.message}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "연결 테스트에 실패했습니다.");
    } finally {
      setTesting(null);
    }
  }

  const modelOptions = useMemo(() => {
    if (!data) return [] as string[];
    const fromBreakdown = data.usage.breakdown.map((row) => row.model).filter((item): item is string => Boolean(item));
    const fromLogs = data.usage.logs.map((log) => log.model).filter((item): item is string => Boolean(item));
    return [...new Set([...fromBreakdown, ...fromLogs])];
  }, [data]);

  if (!data) {
    return (
      <section className="card stack" data-testid="admin-api-usage">
        <p className="muted">{error ?? "AI 사용량을 불러오는 중입니다…"}</p>
      </section>
    );
  }

  const { settings, keys, tests, usage } = data;
  const callTotal = usage.breakdown.reduce((sum, row) => sum + row.runs, 0);

  return (
    <div className="stack" data-testid="admin-api-usage">
      {error && <div className="notice notice-danger" role="alert">{error}</div>}
      {notice && <div className="notice notice-info small" data-testid="api-usage-notice">{notice}</div>}

      <div className="admin-kpi-grid">
        <div className="admin-kpi">
          <span>이번 달 호출</span>
          <strong>{num(usage.monthCalls)}건</strong>
          <em>성공 {num(usage.monthSucceeded)} · 실패 {num(usage.monthFailed)}</em>
        </div>
        <div className="admin-kpi">
          <span>이번 달 원가</span>
          <strong>{won(usage.monthCostKrw)}</strong>
          <em>오늘 {won(usage.todayCostKrw)}</em>
        </div>
        <div className="admin-kpi">
          <span>성공률</span>
          <strong>{usage.monthCalls > 0 ? `${usage.successRate}%` : "-"}</strong>
          <em>평균 응답 {ms(usage.avgMs)}</em>
        </div>
        <div className="admin-kpi">
          <span>누적 호출</span>
          <strong>{num(usage.allCalls)}건</strong>
          <em>누적 원가 {won(usage.allCostKrw)}</em>
        </div>
      </div>

      <div className="admin-chart-grid">
        <section className="card stack admin-chart-card">
          <h2 style={{ margin: 0 }}>최근 14일 호출 원가</h2>
          <GroupedBarChart
            labels={usage.daily.map((point) => point.day)}
            series={[{ label: "원가", values: usage.daily.map((point) => point.costKrw), color: "var(--primary)" }]}
            ariaLabel="최근 14일 AI 호출 원가"
            format={compactWon}
            emptyText="최근 14일 동안 AI 호출이 없었습니다."
          />
          <p className="muted small" style={{ margin: 0 }}>
            호출 {num(usage.daily.reduce((sum, point) => sum + point.calls, 0))}건 · 실패{" "}
            {num(usage.daily.reduce((sum, point) => sum + point.failed, 0))}건 (최근 14일)
          </p>
        </section>

        <section className="card stack">
          <h2 style={{ margin: 0 }}>공급자·모델별 비중</h2>
          <ShareBars
            rows={usage.breakdown.map((row) => ({
              label: `${providerLabel(row.provider)}${row.model ? ` · ${row.model}` : ""}`,
              sub: `${num(row.runs)}건 · 성공률 ${row.successRate}% · ${ms(row.avgMs)}`,
              value: row.chargedKrw,
              percent: callTotal > 0 ? Math.round((row.runs / callTotal) * 100) : 0,
              tone: row.provider === "openai" ? "accent" : "primary",
            }))}
          />
        </section>
      </div>

      <section className="card stack" data-testid="admin-ai-settings">
        <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={{ margin: 0 }}>AI 공급자 · 키 설정</h2>
            <p className="muted small" style={{ margin: "4px 0 0" }}>
              키는 저장 후 마스킹되며 화면·응답·로그에 평문으로 남지 않습니다. 비워 두면 기존 값을 유지합니다.
            </p>
          </div>
          <span className={`chip ${settings.enabled ? "chip-approved" : "chip-block"}`} data-testid="ai-enabled-chip">
            {settings.enabled ? "AI 생성 ON" : "AI 생성 OFF"}
          </span>
        </div>

        <div className="admin-form">
          <label className="field">
            <span>AI 생성</span>
            <select
              value={form.enabled ? "on" : "off"}
              onChange={(event) => setForm({ ...form, enabled: event.target.value === "on" })}
              data-testid="ai-enabled-select"
            >
              <option value="on">사용 (ON)</option>
              <option value="off">중지 (OFF)</option>
            </select>
          </label>
          <label className="field">
            <span>공급자 우선순위</span>
            <select
              value={form.providerOrder}
              onChange={(event) => setForm({ ...form, providerOrder: event.target.value as typeof form.providerOrder })}
              data-testid="ai-provider-order"
            >
              <option value="auto">자동 (Gemini → OpenAI)</option>
              <option value="gemini">Gemini 우선</option>
              <option value="openai">OpenAI 우선</option>
            </select>
          </label>
          <label className="field">
            <span>폴백</span>
            <select
              value={form.fallback ? "on" : "off"}
              onChange={(event) => setForm({ ...form, fallback: event.target.value === "on" })}
            >
              <option value="on">우선 공급자 실패 시 다음 공급자로</option>
              <option value="off">한 공급자만 사용</option>
            </select>
          </label>
          <label className="field">
            <span>월 AI 예산 상한(원)</span>
            <input
              type="number"
              min={0}
              step={1000}
              value={form.monthlyBudgetKrw}
              onChange={(event) => setForm({ ...form, monthlyBudgetKrw: Number(event.target.value) })}
              data-testid="ai-budget"
            />
          </label>
          <label className="field">
            <span>회원 1인당 일일 한도(건)</span>
            <input
              type="number"
              min={0}
              value={form.perUserDailyLimit}
              onChange={(event) => setForm({ ...form, perUserDailyLimit: Number(event.target.value) })}
              data-testid="ai-daily-limit"
            />
            <em className="muted small">0 = 제한 없음</em>
          </label>
          <label className="field">
            <span>회원 1인당 월 한도(건)</span>
            <input
              type="number"
              min={0}
              value={form.perUserMonthlyLimit}
              onChange={(event) => setForm({ ...form, perUserMonthlyLimit: Number(event.target.value) })}
              data-testid="ai-monthly-limit"
            />
            <em className="muted small">0 = 제한 없음</em>
          </label>
        </div>

        <div className="admin-key-grid">
          {(["openai", "gemini"] as const).map((target) => {
            const key = keys[target];
            const test = tests[target];
            return (
              <div className="admin-key-card" key={target}>
                <div className="row between">
                  <strong>{target === "openai" ? "OpenAI" : "Gemini"}</strong>
                  <span className={`chip ${key.source === "none" ? "chip-draft" : "chip-approved"}`}>
                    {key.source === "none" ? "키 없음" : key.source === "db" ? "관리자 저장" : "환경변수"}
                  </span>
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {key.masked || "등록된 키 없음"}
                </p>
                <label className="field">
                  <span>새 키로 교체</span>
                  <input
                    type="password"
                    value={target === "openai" ? form.openaiKey : form.geminiKey}
                    onChange={(event) =>
                      setForm({ ...form, [target === "openai" ? "openaiKey" : "geminiKey"]: event.target.value })
                    }
                    placeholder="비우면 유지 · '-' 입력 시 저장된 키 삭제"
                    data-testid={`ai-key-${target}`}
                  />
                </label>
                <div className="row between" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => runTest(target)}
                    disabled={testing !== null}
                    data-testid={`ai-test-${target}`}
                  >
                    {testing === target ? "확인 중…" : "연결 테스트"}
                  </button>
                  <span className="small muted">{test ? `${new Date(test.testedAt).toLocaleString("ko-KR")}` : "테스트 기록 없음"}</span>
                </div>
                {test && (
                  <p className={`small ${test.ok ? "text-ok" : "text-danger"}`} style={{ margin: 0 }}>
                    {test.ok ? "✓" : "✕"} {test.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
          <span className="small muted">
            건당 추정 원가 — 분석 {won(settings.analysisCostKrw)} · 카피 {won(settings.copyCostKrw)} · 이미지{" "}
            {won(settings.imageCostKrw)}
          </span>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="ai-save">
            {busy ? "저장 중…" : "AI 운영 설정 저장"}
          </button>
        </div>
      </section>

      <section className="card stack" data-testid="admin-api-logs">
        <div className="admin-section-head">
          <h2 style={{ margin: 0 }}>API 호출 상세 로그</h2>
          <div className="admin-filters">
            <select value={status} onChange={(event) => setStatus(event.target.value)} data-testid="log-filter-status">
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <select value={provider} onChange={(event) => setProvider(event.target.value)} data-testid="log-filter-provider">
              <option value="">전체 공급자</option>
              <option value="gemini">Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="local">로컬</option>
            </select>
            <select value={model} onChange={(event) => setModel(event.target.value)} aria-label="모델" data-testid="log-filter-model">
              <option value="">전체 모델</option>
              {modelOptions.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="admin-table admin-table-scroll">
          <div className="admin-row admin-row-logs head">
            <span>일시</span><span>회원</span><span>작업</span><span>모델</span><span>결과</span><span>소요</span><span>원가</span>
          </div>
          {usage.logs.map((log) => (
            <div className="admin-row admin-row-logs" key={log.id} data-testid={`api-log-${log.id}`}>
              <span className="small muted">{shortDateTime(log.createdAt)}</span>
              <span className="small">
                {log.memberEmail ?? "게스트"}
                {log.projectTitle && <em className="small muted">{log.projectTitle}</em>}
              </span>
              <span className="small">{kindLabel(log.kind)}</span>
              <span className="small">
                {log.provider}
                {log.model && <em className="small muted">{log.model}</em>}
              </span>
              <span>
                <span className={`chip ${log.status === "succeeded" ? "chip-approved" : log.status === "pending" ? "chip-draft" : "chip-block"}`}>
                  {statusLabel(log.status)}
                </span>
                {log.error && <em className="small muted">{log.error.slice(0, 80)}</em>}
              </span>
              <span className="small">{ms(log.durationMs)}</span>
              <span className="small">{won(log.chargedKrw)}</span>
            </div>
          ))}
          {usage.logs.length === 0 && <p className="muted small">조건에 맞는 호출 기록이 없습니다.</p>}
        </div>
      </section>
    </div>
  );
}
