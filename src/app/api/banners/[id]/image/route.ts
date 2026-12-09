import type { NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { repos } from "@/lib/repos";
import { unauthorized } from "@/lib/security/errors";
import { readOwner } from "@/lib/security/session";
import { readBannerFile } from "@/lib/services/bannerService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const file = await readBannerFile(repos(), getStorage(), ownerKey, id);
    return new Response(new Uint8Array(file.buffer), {
      headers: { "content-type": file.mime, "cache-control": "private, max-age=60" },
    });
  } catch (error) {
    return fail(error);
  }
}
