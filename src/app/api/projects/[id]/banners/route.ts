import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound } from "@/lib/security/errors";
import { attachBanner } from "@/lib/services/bannerService";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attachSchema = z.object({
  bannerId: z.string().min(1),
  position: z.enum(["top", "bottom"]).optional(),
});

/** 에디터에서 보관함 배너를 클릭 한 번으로 상단/하단에 붙인다. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    const store = repos();
    const project = getProjectOrThrow(store, id, ownerKey);
    const body = await readJson(request, attachSchema);
    const banner = store.banners.get(project.ownerKey, body.bannerId);
    if (!banner) throw notFound("고정 배너를 찾을 수 없습니다.");

    const result = await attachBanner(store, getStorage(), project, banner, body.position);
    return ok(
      { block: result.block, bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)) },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
