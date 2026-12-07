import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { publishConnectionSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { listPublishConnections, savePublishConnection } from "@/lib/publish/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const response = ok({
      connections: listPublishConnections(repos(), ownerKey),
      note: "로컬 샌드박스는 자격증명 없이 흐름을 검증합니다. 실제 쇼핑몰 게시는 공식 API 승인·테스트 계정이 필요하며 이번 검증에서는 호출하지 않았습니다(미검증).",
      liveTested: false,
    });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const actor = readActor(request);
    requirePermission(actor, "manage_settings");
    const body = await readJson(request, publishConnectionSchema);
    const connection = savePublishConnection(repos(), ownerKey, body);
    const response = ok({
      connection,
      note: "키는 마지막 4자리만 마스킹해 보관합니다. 실제 라이브 API 호출은 미검증입니다.",
    });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
