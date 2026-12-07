import type { NextRequest } from "next/server";
import { fail, ok, readJson } from "@/lib/api";
import { localizationCreateSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { createLocalization, localizationSummary } from "@/lib/i18n/service";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const items = store.localizations.list(project.id);
    return ok({
      localizations: items.map(localizationSummary),
      details: items,
      available: ["en", "ja"],
      provider: process.env.NDP_TRANSLATE_PROVIDER === "external" ? "external_translate" : "local_dictionary",
      externalCalls: false,
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    requirePermission(actor, "edit");
    const project = getProjectOrThrow(store, id, readOwner(request));
    const body = await readJson(request, localizationCreateSchema);
    const localization = await createLocalization(store, project, body.locale);
    return ok(
      {
        localization,
        summary: localizationSummary(localization),
        note: "수치·단위는 원문 그대로 잠겼습니다. 단위 변환은 후보로만 만들고 승인 전에는 출력에 반영하지 않습니다.",
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
