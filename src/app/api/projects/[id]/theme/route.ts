import { reserveTextCall } from "@/lib/ai/textGate";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson, resolveOwnerKey } from "@/lib/api";
import { repos } from "@/lib/repos";
import { badRequest } from "@/lib/security/errors";
import { getProjectOrThrow, loadBundle } from "@/lib/services/projectService";
import { applyPalette } from "@/lib/services/assetService";
import { extractPalette } from "@/lib/photos/palette";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 15 * 1024 * 1024;

const paletteSchema = z.object({
  primary: z.string().min(4).max(9),
  accent: z.string().min(4).max(9),
  background: z.string().min(4).max(9),
  text: z.string().min(4).max(9),
  mood: z.string().max(40).optional(),
});

/** AI 없이 직접 고른 색감을 적용한다(사진·블록 스타일에 함께 반영). */
export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    const body = await readJson(request, paletteSchema);
    const hex = (value: string) => (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value.toUpperCase() : null);
    const primary = hex(body.primary);
    const accent = hex(body.accent);
    const background = hex(body.background);
    const text = hex(body.text);
    if (!primary || !accent || !background || !text) {
      throw badRequest("색은 #RRGGBB 형식으로 입력해 주세요.");
    }
    applyPalette(store, project, { primary, accent, background, text, mood: body.mood ?? "직접 지정" });
    return ok({ bundle: loadBundle(store, getProjectOrThrow(store, id, owner)) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);

    const form = await request.formData();
    const file = form.get("reference");
    if (!(file instanceof File)) throw badRequest("레퍼런스 이미지를 첨부해 주세요.");
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) throw badRequest("레퍼런스 이미지는 15MB 이하만 올릴 수 있습니다.");

    // 외부 Vision 호출은 예산·빈도 한도 안에서만 한다. 막히면 로컬 색 추출로 처리한다.
    const ticket = reserveTextCall(store, project, "palette");
    let extracted: Awaited<ReturnType<typeof extractPalette>>;
    try {
      extracted = await extractPalette(buffer, file.name, { allowRemote: ticket !== null });
      if (extracted.provider.startsWith("local")) ticket?.fail("로컬 추출로 처리");
      else ticket?.succeed();
    } catch (error) {
      ticket?.fail(error instanceof Error ? error.message : "색감 추출 실패");
      throw error;
    }
    applyPalette(store, project, extracted.palette);

    return ok(
      {
        palette: extracted.palette,
        provider: extracted.provider,
        model: extracted.model,
        bundle: loadBundle(store, getProjectOrThrow(store, id, owner)),
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const store = repos();
    const owner = resolveOwnerKey(store, request);
    const project = getProjectOrThrow(store, id, owner);
    store.projects.update(project.id, { palette: null });
    return ok({ bundle: loadBundle(store, getProjectOrThrow(store, id, owner)) });
  } catch (error) {
    return fail(error);
  }
}
