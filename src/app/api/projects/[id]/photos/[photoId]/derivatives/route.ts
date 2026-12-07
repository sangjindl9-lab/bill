import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { derivativeInputSchema } from "@/lib/photos/derive";
import { renderDerivative } from "@/lib/photos/derive";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { notFound, unprocessable } from "@/lib/security/errors";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { getStorage, storageKeys } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; photoId: string }> },
) {
  try {
    const { id, photoId } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const photo = store.photos.get(project.id, photoId);
    if (!photo) throw notFound("사진을 찾지 못했습니다.");

    const body = await readJson(request, derivativeInputSchema);
    const storage = getStorage();
    const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
    const originalKey = storageKeys.original(project.id, photo.id, ext);
    if (!storage.exists(originalKey)) throw notFound("원본 사진 파일이 없습니다.");

    const original = await storage.get(originalKey);
    const result = await renderDerivative(original, body);
    if (result.buffer.byteLength > 12 * 1024 * 1024) {
      throw unprocessable("파생본 용량이 너무 큽니다. 보정 범위를 줄여 주세요.");
    }

    const derivativeId = randomUUID();
    await storage.put(storageKeys.derivative(project.id, derivativeId), result.buffer);
    const derivative = {
      id: derivativeId,
      projectId: project.id,
      photoId: photo.id,
      kind: body.kind,
      params: result.params,
      width: result.width,
      height: result.height,
      provider: "local",
      staged: false,
      label: "",
      createdAt: new Date().toISOString(),
    };
    store.derivatives.insert(derivative);

    return ok(
      {
        derivative,
        notes: result.notes,
        bundle: loadBundle(store, getProjectOrThrow(store, id, project.ownerKey)),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
