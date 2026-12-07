import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { analyzeImage } from "@/lib/photos/analyze";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest, forbidden, notFound, unauthorized } from "@/lib/security/errors";
import { getStorage, storageKeys } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const store = repos();
    const kit = store.brandKits.get(id);
    if (!kit) throw notFound("브랜드 키트를 찾지 못했습니다.");
    if (kit.ownerKey !== ownerKey) throw forbidden();

    const form = await request.formData();
    const file = form.get("logo");
    if (!(file instanceof File)) throw badRequest("로고 이미지를 올려 주세요.");
    const buffer = Buffer.from(await file.arrayBuffer());
    let analysis;
    try {
      analysis = await analyzeImage(buffer);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "이미지를 읽지 못했습니다.");
    }
    const key = storageKeys.brandLogo(ownerKey, kit.id, analysis.ext);
    await getStorage().put(key, buffer);
    store.brandKits.update(kit.id, { logoAssetId: key });
    return ok({ brandKit: store.brandKits.get(kit.id) }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const store = repos();
    const kit = store.brandKits.get(id);
    if (!kit) throw notFound("브랜드 키트를 찾지 못했습니다.");
    if (kit.ownerKey !== ownerKey) throw forbidden();
    if (!kit.logoAssetId) throw notFound("로고가 없습니다.");
    const buffer = await getStorage().get(kit.logoAssetId);
    return new Response(new Uint8Array(buffer), {
      headers: { "content-type": "image/png", "cache-control": "private, no-store" },
    });
  } catch (error) {
    return fail(error);
  }
}
