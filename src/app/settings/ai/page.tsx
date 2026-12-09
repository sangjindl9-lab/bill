"use client";

import { useEffect, useState } from "react";
import { apiFetch, formatDate } from "@/lib/client/api";

interface AiSettings {
  mode: string;
  provider: string;
  model: string | null;
  externalCalls: boolean;
  keyConfigured: boolean;
  budgetVisible?: boolean;
  monthlyBudgetKrw: number;
  spentKrw: number;
  remainingKrw: number;
  priceNote: string;
}

interface Usage {
  month: string;
  monthlyBudgetKrw: number | null;
  spentKrw: number | null;
  reservations: { id: string; amountKrw: number; status: string; createdAt: string }[];
  runs: {
    id: string;
    kind: string;
    provider: string;
    status: string;
    estimatedKrw: number;
    chargedKrw: number;
    needsReview: boolean;
    createdAt: string;
    error: string | null;
  }[];
}

export default function AiSettingsPage() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([apiFetch<AiSettings>("/api/settings/ai"), apiFetch<Usage>("/api/usage")])
      .then(([nextSettings, nextUsage]) => {
        setSettings(nextSettings);
        setUsage(nextUsage);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="stack" data-testid="ai-settings">
      <div className="page-head">
        <div>
          <h1>AI 설정·사용량</h1>
          <p className="muted">유료 AI는 기본 OFF, 월 예산은 기본 0원입니다. 키가 없어도 템플릿·수동 편집·저장·내보내기는 모두 동작합니다.</p>
        </div>
      </div>

      {error && <div className="notice notice-danger">{error}</div>}

      {settings && (
        <div className="card stack">
          <h2>현재 설정</h2>
          <div className="row">
            <span className={`chip ${settings.externalCalls ? "chip-review" : "chip-approved"}`}>
              {settings.externalCalls ? "외부 호출 가능" : "외부 호출 없음"}
            </span>
            <span className="chip chip-draft">모드 {settings.mode}</span>
            <span className="chip chip-draft">제공자 {settings.provider}</span>
            {settings.model && <span className="chip chip-draft">모델 {settings.model}</span>}
          </div>
          <div className="meta-line">
            {settings.budgetVisible && (
              <>
            <span>월 예산 {settings.monthlyBudgetKrw.toLocaleString("ko-KR")}원</span>
            <span>사용 {settings.spentKrw.toLocaleString("ko-KR")}원</span>
            <span>남음 {settings.remainingKrw.toLocaleString("ko-KR")}원</span>
              </>
            )}
            <span>키 설정 {settings.keyConfigured ? "됨" : "안 됨"}</span>
          </div>
          <p className="small muted">{settings.priceNote}</p>
          <div className="notice notice-info small">
            유료 호출을 켜려면 서버 환경변수 <code>NDP_AI_MODE=enabled</code>, <code>ANTHROPIC_API_KEY</code>,{" "}
            <code>NDP_AI_MONTHLY_BUDGET_KRW</code> 를 설정해야 합니다. 키는 서버에서만 쓰이고 화면·로그·출력물에 남지 않습니다.
            이번 1차 검증에서는 실제 Claude 호출을 하지 않았습니다(Claude 실서비스 호출 미검증).
          </div>
        </div>
      )}

      {usage && (
        <div className="card stack">
          <h2>{usage.month} 사용 기록</h2>
          <div className="meta-line">
            <span>예약·차감 합계 {(usage.spentKrw ?? 0).toLocaleString("ko-KR")}원</span>
            <span>예약 {usage.reservations.length}건</span>
          </div>
          {usage.runs.length === 0 && <p className="small muted">이번 달 AI 실행 기록이 없습니다.</p>}
          {usage.runs.length > 0 && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0", padding: 6 }}>시각</th>
                  <th style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0", padding: 6 }}>종류</th>
                  <th style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0", padding: 6 }}>상태</th>
                  <th style={{ textAlign: "right", borderBottom: "1px solid #e2e8f0", padding: 6 }}>추정</th>
                  <th style={{ textAlign: "right", borderBottom: "1px solid #e2e8f0", padding: 6 }}>차감</th>
                </tr>
              </thead>
              <tbody>
                {usage.runs.map((run) => (
                  <tr key={run.id}>
                    <td style={{ padding: 6 }}>{formatDate(run.createdAt)}</td>
                    <td style={{ padding: 6 }}>{run.kind}</td>
                    <td style={{ padding: 6 }}>
                      {run.status}
                      {run.needsReview ? " (확인 필요)" : ""}
                    </td>
                    <td style={{ padding: 6, textAlign: "right" }}>{run.estimatedKrw.toLocaleString("ko-KR")}원</td>
                    <td style={{ padding: 6, textAlign: "right" }}>{run.chargedKrw.toLocaleString("ko-KR")}원</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card stack">
        <h2>비용을 통제하는 방식</h2>
        <ul className="small">
          <li>호출 전에 작업별 최대 비용을 예약하고, 월 한도를 넘으면 외부로 보내지 않습니다.</li>
          <li>같은 멱등키의 중복 클릭·네트워크 재전송은 한 번의 작업으로 처리합니다.</li>
          <li>결과가 불명확한 타임아웃은 자동으로 다시 호출하지 않고 ‘확인 필요’로 남깁니다.</li>
          <li>사진 추가·고해상도 작업도 같은 월 한도에 합산합니다.</li>
        </ul>
      </div>
    </div>
  );
}
