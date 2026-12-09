import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { publicOps } from "@/lib/services/opsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 로그인 없이 읽는 공지 배너·점검 안내. 개인정보는 담지 않는다. */
export async function GET() {
  try {
    return ok(publicOps(repos()));
  } catch (error) {
    return fail(error);
  }
}
