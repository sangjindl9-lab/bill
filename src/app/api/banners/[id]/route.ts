import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { forbidden, notFound, unauthorized } from "@/lib/security/errors";
import { readOwner } from "@/lib/security/session";
import { removeBanner } from "@/lib/services/bannerService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().max(60).optional(),
  position: z.enum(["top", "bottom"]).optional(),
  autoAttach: z.boolean().optional(),
  orderIndex: z.number().int().min(0).max(100).optional(),
});

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const store = repos();
    const banner = store.banners.get(ownerKey, id);
    if (!banner) throw notFound("고정 배너를 찾을 수 없습니다.");
    if (banner.ownerKey !== ownerKey) throw forbidden();

    const patch = await readJson(request, patchSchema);
    store.banners.update(ownerKey, id, patch);
    return ok({ banner: { ...store.banners.get(ownerKey, id), imageUrl: `/api/banners/${id}/image` } });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    await removeBanner(repos(), getStorage(), ownerKey, id);
    return ok({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
