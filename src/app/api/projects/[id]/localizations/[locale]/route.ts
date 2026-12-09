import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { localizationPatchSchema } from "@/lib/domain/phase23";
import { repos } from "@/lib/repos";
import { badRequest } from "@/lib/security/errors";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { localizationSummary, setLocalizationStatus, updateLocalization } from "@/lib/i18n/service";
import { readActor, requirePermission } from "@/lib/team/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseLocale(value: string): "en" | "ja" {
  if (value === "en" || value === "ja") return value;
  throw badRequest("지원하지 않는 언어입니다. (en / ja)");
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string; locale: string }> }) {
  try {
    const { id, locale } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const localization = store.localizations.get(project.id, parseLocale(locale));
    if (!localization) return ok({ localization: null, summary: null });
    return ok({ localization, summary: localizationSummary(localization) });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string; locale: string }> }) {
  try {
    const { id, locale } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, localizationPatchSchema);
    if (body.approve) requirePermission(actor, "approve");
    else requirePermission(actor, "edit");
    const localization = updateLocalization(store, project, parseLocale(locale), body);
    return ok({ localization, summary: localizationSummary(localization) });
  } catch (error) {
    return fail(error);
  }
}

const statusSchema = z.object({ action: z.enum(["submit", "approve"]) });

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string; locale: string }> }) {
  try {
    const { id, locale } = await ctx.params;
    const store = repos();
    const actor = readActor(request);
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, statusSchema);
    if (body.action === "approve") requirePermission(actor, "approve");
    else requirePermission(actor, "request_review");
    const localization = setLocalizationStatus(store, project, parseLocale(locale), body.action);
    return ok({ localization, summary: localizationSummary(localization) });
  } catch (error) {
    return fail(error);
  }
}
