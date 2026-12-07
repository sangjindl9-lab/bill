import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest } from "@/lib/security/errors";
import { addPhoto, getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));

    const form = await request.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) throw badRequest("사진 파일을 첨부해 주세요.");

    const photo = await addPhoto(store, getStorage(), project, {
      name: file.name,
      buffer: Buffer.from(await file.arrayBuffer()),
    });

    return ok(
      { photo, bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)) },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
