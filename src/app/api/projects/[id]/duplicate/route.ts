import type { NextRequest } from "next/server";
import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow, duplicateAsTemplate } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ownerKey = readOwner(request);
    const store = repos();
    const source = getProjectOrThrow(store, id, ownerKey);
    const project = duplicateAsTemplate(store, source, ownerKey as string);
    return ok({ project, note: "레이아웃과 스타일만 복제했습니다. 사진·SKU·사양은 비어 있습니다." }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
