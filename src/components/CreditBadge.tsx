"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";

interface PlanSummary {
  currentPlan: { id: string; name: string; monthlyProjects: number };
  usage: { remaining: number; limit: number; projects: number; month: string };
}

/**
 * 헤더에 항상 보이는 크레딧 배지.
 * 남은 크레딧(이번 달 포함 건수 − 사용 건수)과 충전 링크만 보여 주고, 실패해도 화면을 막지 않는다.
 */
export default function CreditBadge() {
  const [data, setData] = useState<PlanSummary | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<PlanSummary>("/api/plans"));
    } catch {
      // 배지는 보조 정보 — 실패해도 다른 기능은 그대로 쓴다.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const remaining = data?.usage.remaining;
  const limit = data?.usage.limit;

  return (
    <a
      className="credit-badge"
      href="/plans"
      data-testid="credit-badge"
      title={
        data
          ? `${data.currentPlan.name} 플랜 · 이번 달 ${limit}건 중 ${data.usage.projects}건 사용, ${remaining}건 남음`
          : "남은 크레딧과 요금제 보기"
      }
    >
      <span className="credit-coin" aria-hidden="true">
        🪙
      </span>
      <span className="credit-badge-label">
        <span className="credit-prefix">남은 </span>크레딧
      </span>
      <strong data-testid="credit-remaining">{remaining === undefined ? "–" : `${remaining}건`}</strong>
      <span className="credit-recharge">충전</span>
    </a>
  );
}
