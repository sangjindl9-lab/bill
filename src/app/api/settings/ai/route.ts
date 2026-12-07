import { fail, ok } from "@/lib/api";
import { repos } from "@/lib/repos";
import { aiSettings } from "@/lib/services/aiService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return ok(aiSettings(repos()));
  } catch (error) {
    return fail(error);
  }
}
