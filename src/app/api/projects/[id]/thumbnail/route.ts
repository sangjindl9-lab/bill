import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { createThumbnail } from "@/lib/services/assetService";
import { getStorage } from "@/lib/storage";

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
    const owner = readOwner(request);
    const project = getProjectOrThrow(store, id, owner);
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
