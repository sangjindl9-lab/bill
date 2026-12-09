"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { apiFetch } from "@/lib/client/api";

interface PlanSummary {
  currentPlan: { id: string; name: string; monthlyProjects: number };
  usage: { remaining: number; limit: number; projects: number; month: string };
}

interface AuthSummary {
  user: { id: string; name: string } | null;
}

/**
 * 헤더에 항상 보이는 크레딧 배지.
 *
 * 로그인한 회원에게만 "크레딧 N건"을 보여 준다. 로그인하지 않은 방문자에게는
 * 바로 만들 수 있다는 인상을 주지 않도록 "로그인하고 무료 체험"으로 안내하고 /login 으로 보낸다.
 */
export default function CreditBadge() {
  const pathname = usePathname();
  const [data, setData] = useState<PlanSummary | null>(null);
  const [user, setUser] = useState<AuthSummary["user"] | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const auth = await apiFetch<AuthSummary>("/api/auth/me");
      setUser(auth.user ?? null);
      if (auth.user) setData(await apiFetch<PlanSummary>("/api/plans"));
      else setData(null);
    } catch {
      // 배지는 보조 정보 — 실패해도 다른 기능은 그대로 쓴다.
    } finally {
      setLoaded(true);
    }
  }, []);

  // 페이지를 옮길 때마다(로그인·로그아웃 직후 포함) 다시 읽는다.
  useEffect(() => {
    void load();
  }, [load, pathname]);

  useEffect(() => {
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  if (user) {
    const remaining = data?.usage.remaining;
    const limit = data?.usage.limit;
    return (
      <a
        className="credit-badge"
        href="/plans"
        data-testid="credit-badge"
        data-guest="false"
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

  return (
    <a
      className="credit-badge"
      href="/login?next=/new"
      data-testid="credit-badge"
      data-guest="true"
      title="로그인하고 무료 체험 1건을 시작할 수 있습니다. 무료 체험은 미리보기·편집 전용입니다."
    >
      <span className="credit-coin" aria-hidden="true">
        🎁
      </span>
      <span className="credit-badge-label">
        <span className="credit-prefix">로그인하고 </span>무료 체험
      </span>
      <strong data-testid="credit-remaining">{loaded ? "1건" : "–"}</strong>
      <span className="credit-recharge">시작</span>
    </a>
  );
}
