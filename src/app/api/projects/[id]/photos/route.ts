import type { NextRequest } from "next/server";
import { fail, ok, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { badRequest } from "@/lib/security/errors";
import { addPhoto, getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));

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
