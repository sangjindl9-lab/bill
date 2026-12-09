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
        ],
      },
    ];
  },
};

export default nextConfig;
