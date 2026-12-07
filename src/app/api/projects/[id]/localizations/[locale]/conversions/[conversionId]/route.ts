import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { approveConversion, localizationSummary } from "@/lib/i18n/service";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ approved: z.boolean() });

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; locale: string; conversionId: string }> },
) {
  try {
    const { id, locale, conversionId } = await ctx.params;
    if (locale !== "en" && locale !== "ja") throw badRequest("지원하지 않는 언어입니다.");
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "edit");
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, schema);
    const localization = approveConversion(store, project, locale, conversionId, body.approved);
    return ok({ localization, summary: localizationSummary(localization) });
  } catch (error) {
    return fail(error);
  }
}
