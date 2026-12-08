import type { Metadata } from "next";
import "./globals.css";
import NotificationBell from "@/components/NotificationBell";

export const metadata: Metadata = {
  title: "누구나 상세 페이지",
  description:
    "상품 사진 1~2장으로 상세페이지 초안을 만들고, 사실을 검수·편집한 뒤 쇼핑몰 등록용 파일로 내려받는 한국어 웹앱",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header className="app-header">
          <a className="brand" href="/" data-testid="app-title">
            <span className="brand-mark">누</span>
            <span>누구나 상세 페이지</span>
          </a>
          <nav className="app-nav" aria-label="주요 메뉴">
            <a href="/">프로젝트</a>
            <a href="/new">새 상품</a>
            <a href="/batch">일괄 제작</a>
            <a href="/team">팀</a>
            <a href="/integrations">연동</a>
            <a href="/settings/brand">브랜드 키트</a>
            <a href="/settings/ai">AI 설정·사용량</a>
            <a href="/plans">요금제</a>
            <a href="/guide">사용 설명서</a>
          </nav>
          <NotificationBell />
        </header>
        <main className="app-main">{children}</main>
        <footer className="app-footer">
          누구나 상세 페이지 · 1·2·3차 + 통합 AI 명령 · 승인된 사실만으로 상세페이지를 만듭니다. 외부 유료 API·라이브 쇼핑몰·PG 결제는
          미검증입니다.
        </footer>
      </body>
    </html>
  );
}
