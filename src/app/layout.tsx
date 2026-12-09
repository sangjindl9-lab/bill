import { siteUrl } from "@/lib/siteUrl";
import type { Metadata } from "next";
import "./globals.css";
import OpsNotice from "@/components/OpsNotice";
import SiteChrome from "@/components/SiteChrome";

const TITLE = "누구나 상세 페이지 — 사진 1장으로 2분 만에 완성하는 AI 상세페이지";
const DESCRIPTION =
  "상품 사진 1장을 올리면 AI가 착용컷·연출컷·판매 카피를 만들고, 말 한마디로 고쳐 쿠팡·스마트스토어·토스·자사몰 규격 그대로 내보냅니다. 수정은 0코인.";

export function generateMetadata(): Metadata {
  const base = siteUrl();
  return {
    metadataBase: new URL(base),
    title: TITLE,
    description: DESCRIPTION,
    openGraph: { type: "website", locale: "ko_KR", url: base, siteName: "누구나 상세 페이지", title: TITLE, description: DESCRIPTION },
    twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
  };
}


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
        <SiteChrome>{children}</SiteChrome>
      </body>
    </html>
  );
}
