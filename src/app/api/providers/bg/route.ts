import { fail, ok } from "@/lib/api";
import { listBgProviders } from "@/lib/photos/background";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok({
      providers: listBgProviders(),
      note: "로컬 Sharp 연출 컷은 무료입니다. 외부 이미지 생성 어댑터는 예상 비용만 계산하며 이번 검증에서는 실제 호출하지 않았습니다(미검증).",
    });
  } catch (error) {
    return fail(error);
  }
}
