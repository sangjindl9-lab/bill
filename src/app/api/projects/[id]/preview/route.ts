import type { NextRequest } from "next/server";
import { fail } from "@/lib/api";
import { getTemplate } from "@/lib/domain/templates";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { renderDetailPageHtml } from "@/lib/render/html";
import { getProjectOrThrow } from "@/lib/services/projectService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, readOwner(request));
    const blocks = store.blocks.list(project.id);
    const photos = store.photos.list(project.id);
    const facts = store.facts.list(project.id);
    const brandKit = project.brandKitId ? store.brandKits.get(project.brandKitId) : null;
    const draft = request.nextUrl.searchParams.get("draft") === "1";

    const html = renderDetailPageHtml({
      productTitle: project.title,
      template: getTemplate(project.templateId),
      channel: getChannelPreset(project.channelPresetId),
      blocks,
      photos,
      facts,
      brandKit,
      imageSrc: (photoId) => `/api/projects/${project.id}/files/photos/${photoId}`,
      watermark: draft || project.status === "draft" || project.status === "needs_review",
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
