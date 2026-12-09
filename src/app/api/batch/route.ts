import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie } from "@/lib/api";
import { repos } from "@/lib/repos";
import { readOwner } from "@/lib/security/session";
import { badRequest, unauthorized } from "@/lib/security/errors";
import { createBatchJob, batchSummary } from "@/lib/batch/service";
import { assertBatchAllowed } from "@/lib/plans/quota";
import { readActor, requirePermission } from "@/lib/team/permissions";
import { currentUser } from "@/lib/auth/cookies";
import { hasUsedTrial, isTrialConsumed, trialSignals } from "@/lib/security/trial";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export async function GET(request: NextRequest) {
  try {
    const ownerKey = readOwner(request);
    if (!ownerKey) return ok({ jobs: [] });
    return ok({ jobs: batchSummary(repos(), ownerKey) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    // 일괄 제작(대량 AI 생성)도 회원만 실행한다.
    if (!currentUser(repos(), request)) {
      throw unauthorized(
        "로그인 및 이메일 인증을 마친 회원만 상세페이지를 만들 수 있습니다.",
        "login_required",
      );
    }
    const actor = readActor(request);
    requirePermission(actor, "batch_run");
    const { ownerKey, shouldSetCookie } = ownerFrom(request);

    // 무료 체험·잔여 건수 부족은 파일을 받기 전에 402 로 막는다(행 수 검사는 파싱 뒤 service 에서 한 번 더).
    const store = repos();
    const trialConsumed =
      isTrialConsumed(store, ownerKey) || hasUsedTrial(store, trialSignals(request));
    assertBatchAllowed(store, ownerKey, 1, new Date(), { trialConsumed });

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest("엑셀/CSV 와 사진 파일을 multipart/form-data 로 올려 주세요.");
    }

    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw badRequest(".csv 또는 .xlsx 파일을 올려 주세요.");
    if (file.size > MAX_FILE_BYTES) throw badRequest("표 파일은 10MB 이하만 올릴 수 있습니다.");
    const fileBuffer = Buffer.from(await file.arrayBuffer());

    const photoFiles = form.getAll("photos").filter((value): value is File => value instanceof File && value.size > 0);
    for (const photo of photoFiles) {
      if (photo.size > MAX_PHOTO_BYTES) throw badRequest(`사진 ${photo.name} 이 너무 큽니다(15MB 이하).`);
    }
    const photos = await Promise.all(
      photoFiles.map(async (photo) => ({ name: photo.name, buffer: Buffer.from(await photo.arrayBuffer()) })),
    );

    const name = typeof form.get("name") === "string" ? String(form.get("name")) : "";
    const result = await createBatchJob(store, {
      ownerKey,
      name,
      fileName: file.name,
      fileBuffer,
      photos,
    });

    const response = ok(
      { job: result.job, rows: result.rows, issues: [], note: "열 연결을 확인하고 실행할 행을 선택하세요." },
      { status: 201 },
    );
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
