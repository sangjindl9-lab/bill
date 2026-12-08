import type { NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { getTemplate } from "@/lib/domain/templates";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { renderDetailPageHtml } from "@/lib/render/html";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { applyApprovedConversions } from "@/lib/i18n/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    let blocks = store.blocks.list(project.id);
    let facts = store.facts.list(project.id);
    let productTitle = project.title;
    const brandKit = project.brandKitId ? store.brandKits.get(project.brandKitId) : null;
    const draft = request.nextUrl.searchParams.get("draft") === "1";
    const editorMode = request.nextUrl.searchParams.get("edit") === "1";
    const locale = request.nextUrl.searchParams.get("locale");
    let localeApproved = false;

    if (locale && locale !== "ko") {
      const localization = store.localizations.get(project.id, locale);
      if (localization) {
        localeApproved = localization.status === "approved";
        blocks = applyApprovedConversions(localization.blocks, localization.conversions);
        facts = localization.facts;
        productTitle = localization.title;
      }
    }

    const html = renderDetailPageHtml({
      productTitle,
      template: getTemplate(project.templateId),
      channel: getChannelPreset(project.channelPresetId),
      blocks,
      photos: store.photos.list(project.id),
      facts,
      brandKit,
      imageSrc: (photoId) => `/api/projects/${project.id}/files/photos/${photoId}`,
      watermark:
        draft ||
        project.status === "draft" ||
        project.status === "needs_review" ||
        (locale !== null && locale !== "ko" && !localeApproved),
      editorMode,
      palette: project.palette ?? null,
    });

    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
