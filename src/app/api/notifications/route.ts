import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { listNotifications, markNotificationRead } from "@/lib/notifications/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const response = ok(listNotifications(repos(), ownerKey));
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}

const schema = z.object({ id: z.string().min(1).max(80) });

export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const body = await readJson(request, schema);
    const response = ok(markNotificationRead(repos(), ownerKey, body.id === "all" ? "all" : body.id));
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
