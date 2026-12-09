"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api";
import type { PublicUser } from "@/lib/domain/users";
import { usePathname, useRouter } from "next/navigation";
import CreditBadge from "@/components/CreditBadge";
import NotificationBell from "@/components/NotificationBell";

const MAIN_NAV = [
  { href: "/", label: "홈" },
  { href: "/workspace", label: "작업실" },
  { href: "/new", label: "새 상품" },
  { href: "/banners", label: "고정 배너" },
  { href: "/batch", label: "일괄 제작" },
  { href: "/plans", label: "요금제" },
];

const MENU_EXTRA = [
  { href: "/guide", label: "사용 설명서" },
  { href: "/team", label: "팀·권한" },
  { href: "/integrations", label: "연동·웹훅" },
  { href: "/settings/brand", label: "브랜드 키트" },
  { href: "/settings/ai", label: "AI 설정·사용량" },
];

/*
 * 관리자 메뉴는 공개 헤더에 두지 않는다.
 * 관리자 세션 쿠키가 이 브라우저에 남아 있어도 방문자 화면에 "관리자"가 보이면
 * 누구나 관리자 화면의 존재를 알게 되고, 주소를 아는 사람은 그대로 들어갈 수 있다.
 * 관리자는 /admin 주소로 직접 들어간다.
 */

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppHeader() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // 이미 로그아웃된 상태여도 화면은 비로그인으로 맞춘다.
    } finally {
      setUser(null);
      setMenuOpen(false);
      setLoggingOut(false);
      router.push("/");
      router.refresh();
    }
  }

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    apiFetch<{ user: PublicUser | null }>("/api/auth/me")
      .then((data) => setUser(data.user))
      .catch(() => setUser(null));
  }, [pathname]);

  const menuItems = [...MAIN_NAV, ...MENU_EXTRA];

  return (
    <>
      <header className="app-header">
      <div className="app-header-inner">
        <a className="brand" href="/" data-testid="app-title">
          <span className="brand-mark" aria-hidden="true">
            누
          </span>
          <span className="brand-text">
            누구나 <b>상세 페이지</b>
          </span>
        </a>

        <nav className="app-nav" aria-label="주요 메뉴">
          {MAIN_NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={isActive(pathname, item.href) ? "is-active" : undefined}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="app-header-actions">
          <CreditBadge />
          {user ? (
            <>
              <a className="header-guide" href="/workspace" data-testid="header-account" title={user.email}>
                <span className="header-avatar" aria-hidden="true">{user.name.slice(0, 1)}</span>
                <span className="guide-text">{user.name}</span>
              </a>
              <button
                type="button"
                className="header-guide header-logout"
                onClick={() => void logout()}
                disabled={loggingOut}
                data-testid="header-logout"
              >
                <span className="guide-text">로그아웃</span>
              </button>
            </>
          ) : (
            <a className="header-guide" href="/login" data-testid="header-login">
              <span className="guide-text">로그인</span>
            </a>
          )}
          <a className="header-guide" href="/guide" aria-label="사용 설명서" data-testid="header-guide">
            <span aria-hidden="true">📖</span>
            <span className="guide-text">사용 설명서</span>
          </a>
          {user ? <NotificationBell /> : null}
          <a className="btn btn-primary header-cta" href="/new" data-testid="header-start">
            무료로 만들기
          </a>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="app-mobile-menu"
            aria-label={menuOpen ? "메뉴 닫기" : "메뉴 열기"}
            onClick={() => setMenuOpen((value) => !value)}
            data-testid="menu-toggle"
          >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
      </div>
      </header>

      {menuOpen && (
        <nav className="app-menu" id="app-mobile-menu" aria-label="모바일 메뉴" data-testid="mobile-menu">
          {menuItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={isActive(pathname, item.href) ? "is-active" : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </a>
          ))}
          <div className="app-menu-account" data-testid="mobile-account">
            {user ? (
              <>
                <div className="app-menu-user">
                  <span className="header-avatar" aria-hidden="true">{user.name.slice(0, 1)}</span>
                  <div>
                    <strong>{user.name}</strong>
                    <span className="app-menu-email">{user.email}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn menu-account-btn"
                  onClick={() => void logout()}
                  disabled={loggingOut}
                  data-testid="mobile-logout"
                >
                  {loggingOut ? "로그아웃 중…" : "로그아웃"}
                </button>
              </>
            ) : (
              <>
                <a className="btn menu-account-btn" href="/login" onClick={() => setMenuOpen(false)} data-testid="mobile-login">
                  로그인
                </a>
                <a
                  className="btn btn-primary menu-account-btn"
                  href="/login?mode=signup"
                  onClick={() => setMenuOpen(false)}
                  data-testid="mobile-signup"
                >
                  회원가입
                </a>
                <a
                  className="btn menu-account-btn"
                  href="/api/auth/google"
                  onClick={() => setMenuOpen(false)}
                  data-testid="mobile-google-login"
                >
                  Google로 계속하기
                </a>
              </>
            )}
          </div>
          <a className="btn btn-primary menu-cta" href="/new" onClick={() => setMenuOpen(false)}>
            무료로 상세페이지 만들기
          </a>
          <div className="app-menu-foot">
            <strong>사진 1장으로 2분 만에 완성</strong>
            카드 등록 없이 무료 1건 · 수정은 0코인 · 쿠팡·스마트스토어 규격 출력
          </div>
        </nav>
      )}
    </>
  );
}
