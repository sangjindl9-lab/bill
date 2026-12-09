import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { repos } from "@/lib/repos";
import { requireAdmin } from "@/lib/auth/cookies";
import {
  effectiveCreditPacks,
  effectivePlans,
  hasCustomAdminPassword,
  readOpsSettings,
  resetAdminPassword,
  saveOpsSettings,
  setAdminPassword,
} from "@/lib/services/opsService";
import { systemStatus } from "@/lib/services/adminOpsService";
import { config } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const planRow = z.object({
  priceKrw: z.number().int().min(0).max(100_000_000).optional(),
  monthlyProjects: z.number().int().min(0).max(100_000).optional(),
  name: z.string().max(40).optional(),
});

const schema = z.object({
  plans: z
    .object({
      free: planRow.optional(),
      starter: planRow.optional(),
      pro: planRow.optional(),
      agency: planRow.optional(),
    })
    .optional(),
  signupBonusProjects: z.number().int().min(0).max(10_000).optional(),
  creditRollover: z.boolean().optional(),
  notice: z
    .object({
      enabled: z.boolean().optional(),
      text: z.string().max(300).optional(),
      link: z.string().max(500).optional(),
      level: z.enum(["info", "warn"]).optional(),
    })
    .optional(),
  maintenance: z
    .object({
      enabled: z.boolean().optional(),
      message: z.string().max(500).optional(),
    })
    .optional(),
  adminPassword: z
    .object({
      currentPassword: z.string().max(100).optional(),
      newPassword: z.string().max(100).optional(),
      reset: z.boolean().optional(),
    })
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    requireAdmin(request);
    const store = repos();
    return ok({
      ops: readOpsSettings(store),
      plans: effectivePlans(store),
      creditPacks: effectiveCreditPacks(store),
      system: systemStatus(store),
      admin: { id: config.adminId, customPassword: hasCustomAdminPassword(store) },
    });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    requireAdmin(request);
    const body = await readJson(request, schema);
    const store = repos();
    let passwordMessage: string | null = null;
    if (body.adminPassword) {
      if (body.adminPassword.reset) {
        resetAdminPassword(store);
        passwordMessage = "관리자 비밀번호를 환경변수(ADMIN_PW) 값으로 되돌렸습니다.";
      } else {
        setAdminPassword(store, body.adminPassword.currentPassword ?? "", body.adminPassword.newPassword ?? "");
        passwordMessage = "관리자 비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 쓰세요.";
      }
    }
    const ops = saveOpsSettings(store, {
      plans: body.plans,
      signupBonusProjects: body.signupBonusProjects,
      creditRollover: body.creditRollover,
      notice: body.notice,
      maintenance: body.maintenance,
    });
    return ok({
      ops,
      plans: effectivePlans(store),
      system: systemStatus(store),
      admin: { id: config.adminId, customPassword: hasCustomAdminPassword(store) },
      message: passwordMessage ?? "운영 설정을 저장했습니다.",
    });
  } catch (error) {
    return fail(error);
  }
}
