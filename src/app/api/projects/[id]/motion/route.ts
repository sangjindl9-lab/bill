import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { createMotionGif } from "@/lib/services/assetService";
import { getStorage } from "@/lib/storage";
import { assertExportAllowed } from "@/lib/plans/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const schema = z.object({
  photoIds: z.array(z.string()).max(4).optional(),
  mode: z.enum(["zoom", "cuts"]).optional(),
  width: z.number().int().min(240).max(640).optional(),
  frames: z.number().int().min(8).max(24).optional(),
  delayMs: z.number().int().min(40).max(400).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    // 움직이는 GIF 도 내려받는 결과물이므로 유료 요금제에서만 만든다.
    assertExportAllowed(store, project.ownerKey);
    const body = await readJson(request, schema);

    const result = await createMotionGif(store, getStorage(), project, body.photoIds ?? [], {
      mode: body.mode,
      width: body.width,
      frames: body.frames,
      delayMs: body.delayMs,
    });

    return ok(
      {
        photo: result.photo,
        frames: result.frames,
        width: result.width,
        height: result.height,
        downloadUrl: `/api/projects/${project.id}/files/photos/${result.photo.id}?download=1`,
        bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
