import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { forbidden, notFound, unauthorized } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  colors: z
    .object({
      primary: z.string().max(20),
      secondary: z.string().max(20),
      background: z.string().max(20),
    })
    .optional(),
  fontFamily: z.string().max(60).optional(),
  tone: z.string().max(200).optional(),
  bannedWords: z.array(z.string().max(40)).max(50).optional(),
  commonNotices: z.string().max(1000).optional(),
});

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const store = repos();
    const kit = store.brandKits.get(id);
    if (!kit) throw notFound("브랜드 키트를 찾지 못했습니다.");
    if (kit.ownerKey !== ownerKey) throw forbidden();
    const body = await readJson(request, patchSchema);
    store.brandKits.update(kit.id, body);
    return ok({ brandKit: store.brandKits.get(kit.id) });
  } catch (error) {
    return fail(error);
  }
}
