import type { NextRequest } from "next/server";
import { ZodError, z } from "zod";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest, unauthorized } from "@/lib/security/errors";
import { saveBanner } from "@/lib/services/bannerService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().max(60).default(""),
  position: z.enum(["top", "bottom"]).default("bottom"),
  autoAttach: z.union([z.boolean(), z.string()]).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const ownerKey = readOwner(request);
    if (!ownerKey) return ok({ banners: [] });
    const banners = repos().banners.listByOwner(ownerKey);
    return ok({
      banners: banners.map((banner) => ({
        ...banner,
        imageUrl: `/api/banners/${banner.id}/image`,
      })),
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest("배너 이미지와 함께 multipart/form-data 로 요청해 주세요.");
    }

    let parsed: z.infer<typeof createSchema>;
    try {
      parsed = createSchema.parse({
        name: typeof form.get("name") === "string" ? String(form.get("name")) : "",
        position: (form.get("position") as string) ?? "bottom",
        autoAttach: (form.get("autoAttach") as string) ?? "true",
      });
    } catch (error) {
      const issue = error instanceof ZodError ? error.issues[0] : null;
      throw badRequest(issue ? `${issue.path.join(".")}: ${issue.message}` : "입력값을 확인해 주세요.");
    }

    const file = form.get("image");
    if (!(file instanceof File) || file.size === 0) throw badRequest("배너 이미지를 올려 주세요.");
    const buffer = Buffer.from(await file.arrayBuffer());
    const autoAttach =
      typeof parsed.autoAttach === "boolean" ? parsed.autoAttach : !["false", "0", "off"].includes(parsed.autoAttach ?? "true");

    const banner = await saveBanner(repos(), getStorage(), {
      ownerKey,
      name: parsed.name || file.name.replace(/\.[^.]+$/, ""),
      position: parsed.position,
      autoAttach,
      buffer,
      mime: file.type || "image/jpeg",
    });

    const response = ok({ banner: { ...banner, imageUrl: `/api/banners/${banner.id}/image` } }, { status: 201 });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
