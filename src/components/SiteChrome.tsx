"use client";

import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import BrandMark from "@/components/BrandMark";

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

/**
 * 사이트 공통 크롬(상단 헤더·푸터).
 * 관리자 화면(/admin)은 일반 사용자용 헤더·푸터를 그리지 않는다. 관리자 화면은 자체 헤더를 쓴다.
 */
export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";

  if (pathname.startsWith("/admin")) {
    return <main className="app-main">{children}</main>;
  }

  return (
    <>
      <AppHeader />
      <main className="app-main">{children}</main>
      <footer className="app-footer">
        <div className="app-footer-inner">
          <div>
            <span className="footer-brand">
              <BrandMark />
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
            <h4>도구</h4>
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
          <p className="app-footer-biz">
            <span>상호 삼우전선</span> · <span>대표 이상진</span> · <span>사업자등록번호 722-08-02496</span> ·{" "}
            <span>통신판매업신고 제2025-서울강남-02460호</span>
            <br />
            <span>서울특별시 강남구 테헤란로 201 (역삼동) 아주빌딩 2층 204호</span> ·{" "}
            <span>고객센터 070-8983-7928</span> · <span>이메일 pm999@naver.com</span>
          </p>
        </div>
      </footer>
    </>
  );
}
