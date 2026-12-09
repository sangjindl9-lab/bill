"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

interface PublicOps {
  notice: { enabled: boolean; text: string; link: string; level: "info" | "warn" };
  maintenance: { enabled: boolean; message: string };
}

/**
 * 운영 공지 배너와 점검 안내.
 * - 공지: 모든 화면 상단에 한 줄로 표시한다.
 * - 점검: 관리자(/admin)를 뺀 화면 위에 안내를 덮는다. 관리자는 설정을 끌 수 있어야 한다.
 *   점검 화면의 관리자 링크는 관리자 세션이 확인된 경우에만 노출한다.
 */
export default function OpsNotice() {
  const pathname = usePathname() ?? "/";
  const [ops, setOps] = useState<PublicOps | null>(null);
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/ops/public", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: PublicOps | null) => {
        if (alive) setOps(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pathname]);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/login", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { admin?: boolean } | null) => {
        if (alive) setAdmin(data?.admin === true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pathname]);

  if (!ops) return null;

  const isAdminPage = pathname.startsWith("/admin");
  const showMaintenance = ops.maintenance.enabled && !isAdminPage;

  return (
    <>
      {ops.notice.enabled && ops.notice.text.trim() && (
        <div className={`ops-banner ${ops.notice.level === "warn" ? "is-warn" : ""}`} role="status" data-testid="ops-banner">
          <span className="ops-banner-text">
            {ops.notice.link ? (
              <a href={ops.notice.link}>{ops.notice.text}</a>
            ) : (
              ops.notice.text
            )}
          </span>
        </div>
      )}

      {showMaintenance && (
        <div className="ops-maintenance" role="alertdialog" aria-modal="true" aria-label="서비스 점검 안내" data-testid="ops-maintenance">
          <div className="ops-maintenance-card">
            <span className="ops-maintenance-badge">점검 중</span>
            <h2>잠시 점검하고 있습니다</h2>
            <p>{ops.maintenance.message}</p>
            {admin && (
              <>
                <p className="small muted">관리자라면 아래 링크에서 점검 모드를 끌 수 있습니다.</p>
                <a className="btn btn-small" href="/admin">관리자 화면</a>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
