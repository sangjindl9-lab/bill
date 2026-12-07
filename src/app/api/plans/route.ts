import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { planOverview } from "@/lib/plans/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerFrom(request);
    const response = ok(planOverview(repos(), ownerKey));
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
