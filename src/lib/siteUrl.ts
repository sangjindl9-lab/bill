/** 공개 주소. NDP_PUBLIC_URL 이 없으면 Railway 가 주는 공개 도메인을 쓴다. */
export function siteUrl(): string {
  const explicit = (process.env.NDP_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  const railway = (process.env.RAILWAY_PUBLIC_DOMAIN || "").trim();
  if (railway) return `https://${railway}`;
  return "http://localhost:3000";
}
