import { ok } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return ok({
    status: "ok",
    app: "누구나 상세 페이지",
    slug: "nuguna-detail-page",
    time: new Date().toISOString(),
  });
}
