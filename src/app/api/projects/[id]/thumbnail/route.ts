import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { createThumbnail } from "@/lib/services/assetService";
import { getStorage } from "@/lib/storage";
import { assertExportAllowed } from "@/lib/plans/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const schema = z.object({
  photoId: z.string().max(80).nullable().optional(),
  badge: z.string().max(20).optional(),
  headline: z.string().max(60).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    // 대표 썸네일도 내려받는 결과물이므로 유료 요금제에서만 만든다.
    assertExportAllowed(store, project.ownerKey);
    const body = await readJson(request, schema);

    const photo = await createThumbnail(store, getStorage(), project, body);

    return ok(
      {
        photo,
        downloadUrl: `/api/projects/${project.id}/files/photos/${photo.id}?download=1`,
        bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
