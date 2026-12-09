import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, ownerFrom, readJson, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { currentUser } from "@/lib/auth/cookies";
import { listNotifications, markNotificationRead } from "@/lib/notifications/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMPTY = { notifications: [], unread: 0 };

export async function GET(request: NextRequest) {
  try {
    // 알림은 로그인한 회원 본인 것만 보여 준다. 비로그인 방문자에게는 아무것도 내려보내지 않는다.
    if (!currentUser(repos(), request)) return ok(EMPTY);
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
    if (!currentUser(repos(), request)) return ok(EMPTY);
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const body = await readJson(request, schema);
    const response = ok(markNotificationRead(repos(), ownerKey, body.id === "all" ? "all" : body.id));
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
