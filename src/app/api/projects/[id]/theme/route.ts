import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest } from "@/lib/security/errors";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { applyPalette } from "@/lib/services/assetService";
import { extractPalette } from "@/lib/photos/palette";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 15 * 1024 * 1024;

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = readOwner(request);
    const project = getProjectOrThrow(store, id, owner);

    const form = await request.formData();
    const file = form.get("reference");
    if (!(file instanceof File)) throw badRequest("레퍼런스 이미지를 첨부해 주세요.");
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) throw badRequest("레퍼런스 이미지는 15MB 이하만 올릴 수 있습니다.");

    const extracted = await extractPalette(buffer, file.name);
    applyPalette(store, project, extracted.palette);

    return ok(
      {
        palette: extracted.palette,
        provider: extracted.provider,
        model: extracted.model,
        bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = readOwner(request);
    const project = getProjectOrThrow(store, id, owner);
    store.projects.update(project.id, { palette: null });
    return ok({ bundle: loadBundle(store, getProjectOrThrow(store, id, owner)) });
  } catch (error) {
    return fail(error);
  }
}
