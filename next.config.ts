import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 네이티브 모듈은 번들링하지 않고 Node 런타임에서 그대로 사용한다.
  serverExternalPackages: ["better-sqlite3", "sharp"],
  poweredByHeader: false,
  // 작은 CI/개발 컨테이너(4GB)에서도 빌드가 OOM 없이 끝나도록 빌드 워커 수를 제한한다.
  experimental: { cpus: 1 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      {
        // 관리자 화면·API 는 캐시하지 않고 검색에도 노출하지 않는다.
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/admin",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // 일반 API 는 색인만 막고, 관리자 API 는 더 구체적인 규칙(noindex, nofollow)을 쓴다.
        // Next 는 같은 헤더를 나중 규칙으로 덮어쓰므로 /api/:path* 를 먼저 둔다.
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
      {
        source: "/api/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
