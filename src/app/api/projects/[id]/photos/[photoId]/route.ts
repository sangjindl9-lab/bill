import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { PHOTO_ROLES } from "@/lib/domain/types";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, loadBundle, updatePhotoRole } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ role: z.enum(PHOTO_ROLES) });

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; photoId: string }> },
) {
  try {
    const { id, photoId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, schema);
    updatePhotoRole(store, project, photoId, body.role);
    return ok(loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)));
  } catch (error) {
    return fail(error);
  }
}
