import type { Metadata } from "next";
import "./globals.css";
import AppHeader from "@/components/AppHeader";
import OpsNotice from "@/components/OpsNotice";

export const metadata: Metadata = {
  title: "누구나 상세 페이지 — 사진 1장으로 2분 만에 완성하는 AI 상세페이지",
  description:
    "상품 사진 1장을 올리면 AI가 착용컷·연출컷·판매 카피를 만들고, 말 한마디로 고쳐 쿠팡·스마트스토어 규격 그대로 내보냅니다. 수정은 0코인, 남은 크레딧은 100% 이월.",
};

const FOOTER_LINKS = [
  { href: "/workspace", label: "작업실" },
  { href: "/new", label: "새 상품 만들기" },
  { href: "/batch", label: "일괄 제작" },
  { href: "/plans", label: "요금제·충전" },
  { href: "/guide", label: "사용 설명서" },
];

const FOOTER_TOOLS = [
  { href: "/team", label: "팀·권한" },
  { href: "/integrations", label: "연동·웹훅" },
  { href: "/settings/brand", label: "브랜드 키트" },
  { href: "/settings/ai", label: "AI 설정·사용량" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
        <meta name="theme-color" content="#2563eb" />
      </head>
      <body>
        <OpsNotice />
        <AppHeader />
        <main className="app-main">{children}</main>
        <footer className="app-footer">
          <div className="app-footer-inner">
            <div>
              <span className="footer-brand">
                <span className="brand-mark" aria-hidden="true">
                  누
                </span>
                누구나 상세 페이지
              </span>
              <p>상품 사진 1장에서 판매용 상세페이지까지.</p>
              <p>AI가 만든 문구·이미지는 판매 전에 반드시 실제 상품과 대조해 확인하세요.</p>
            </div>
            <div>
              <h4>제품</h4>
              <ul>
                {FOOTER_LINKS.map((item) => (
                  <li key={item.href}>
                    <a href={item.href}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4>관리 도구</h4>
              <ul>
                {FOOTER_TOOLS.map((item) => (
                  <li key={item.href}>
                    <a href={item.href}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="app-footer-bottom">
            <span>© 2026 누구나 상세 페이지</span>
            <span>유료 결제(PG)는 아직 연결하지 않았습니다 · 무료 체험으로 시작</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
