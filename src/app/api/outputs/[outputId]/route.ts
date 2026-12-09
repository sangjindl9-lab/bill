import type { NextRequest } from "next/server";
import { fail, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { notFound, forbidden } from "@/lib/security/errors";
import { assertExportAllowed } from "@/lib/plans/access";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  zip: "application/zip",
  json: "application/json; charset=utf-8",
};

export async function GET(request: NextRequest, ctx: { params: Promise<{ outputId: string }> }) {
  try {
    const { outputId } = await ctx.params;
    const ownerKey = resolveOwnerKey(repos(), request);
    const store = repos();
    const output = store.outputs.get(outputId);
    if (!output) throw notFound("출력물을 찾지 못했습니다.");
    const project = store.projects.get(output.projectId);
    if (!project || !ownerKey || project.ownerKey !== ownerKey) throw forbidden();

    // 출력물 파일 다운로드도 유료 요금제(또는 유료 크레딧)에서만 열린다.
    assertExportAllowed(store, project.ownerKey);

    const ext = output.filename.split(".").pop() ?? "zip";
    const buffer = await getStorage().get(output.path);
    // filename* (RFC 5987) 를 모르는 클라이언트도 이름을 받도록 ASCII 대체 이름을 함께 보낸다.
    const asciiFallback = output.filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "'");

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "content-length": String(buffer.byteLength),
        "content-disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(output.filename)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
