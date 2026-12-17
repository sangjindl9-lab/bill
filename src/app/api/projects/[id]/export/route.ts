import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { exportProject } from "@/lib/services/exportService";
import { assertExportAllowed } from "@/lib/plans/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({
  kind: z.enum(["jpg", "png", "combined", "combined_png", "sections_zip", "split_zip", "html_zip", "project_json", "bundle_zip"]),
  draft: z.boolean().optional(),
  sectionBlockIds: z.array(z.string()).max(20).optional(),
  maxHeight: z.number().int().min(500).max(30000).nullable().optional(),
  locale: z.enum(["ko", "en", "ja"]).optional(),
  channelPresetId: z.string().max(40).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const project = getProjectOrThrow(store, id, resolveOwnerKey(store, request));
    const body = await readJson(request, schema);

    // 무료 체험은 미리보기·편집까지 — 실제 내보내기 파일은 유료 요금제에서만 만든다.
    assertExportAllowed(store, project.ownerKey);

    const output = await exportProject(store, project, {
      kind: body.kind,
      draft: body.draft ?? false,
      sectionBlockIds: body.sectionBlockIds,
      maxHeight: body.maxHeight,
      locale: body.locale,
      channelPresetId: body.channelPresetId,
    });

    return ok(
      {
        output: {
          id: output.id,
          kind: output.kind,
          filename: output.filename,
          bytes: output.bytes,
          projectVersion: output.projectVersion,
          createdAt: output.createdAt,
          locale: body.locale ?? "ko",
          downloadUrl: `/api/outputs/${output.id}`,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}
