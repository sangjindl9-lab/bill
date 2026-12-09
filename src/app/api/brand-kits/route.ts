import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { unauthorized } from "@/lib/security/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().min(1).max(80),
  colors: z
    .object({
      primary: z.string().max(20),
      secondary: z.string().max(20),
      background: z.string().max(20),
    })
    .optional(),
  fontFamily: z.string().max(60).optional(),
  tone: z.string().max(200).optional(),
  bannedWords: z.array(z.string().max(40)).max(50).optional(),
  commonNotices: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const ownerKey = readOwner(request);
    if (!ownerKey) return ok({ brandKits: [] });
    return ok({ brandKits: repos().brandKits.listByOwner(ownerKey) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ownerKey = readOwner(request);
    if (!ownerKey) throw unauthorized();
    const body = await readJson(request, createSchema);
    const timestamp = new Date().toISOString();
    const kit = {
      id: randomUUID(),
      ownerKey,
      name: body.name,
      logoAssetId: null,
      colors: body.colors ?? { primary: "#0f172a", secondary: "#2563eb", background: "#f8fafc" },
      fontFamily: body.fontFamily ?? "'Noto Sans KR', sans-serif",
      tone: body.tone ?? "차분하고 정확하게",
      bannedWords: body.bannedWords ?? [],
      commonNotices: body.commonNotices ?? "",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    repos().brandKits.create(kit);
    return ok({ brandKit: kit }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
