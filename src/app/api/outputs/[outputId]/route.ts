import type { NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { repos } from "@/lib/repos";
import { notFound, forbidden } from "@/lib/security/errors";
import { readOwner } from "@/lib/security/session";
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
    const ownerKey = readOwner(request);
    const store = repos();
    const output = store.outputs.get(outputId);
    if (!output) throw notFound("출력물을 찾지 못했습니다.");
    const project = store.projects.get(output.projectId);
    if (!project || !ownerKey || project.ownerKey !== ownerKey) throw forbidden();

    const ext = output.filename.split(".").pop() ?? "zip";
    const buffer = await getStorage().get(output.path);

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "content-length": String(buffer.byteLength),
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(output.filename)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
