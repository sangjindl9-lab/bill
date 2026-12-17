import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createRepositories } from "@/lib/repositories";
import { getDb } from "@/lib/db";
import { signup } from "@/lib/services/authService";
import { createProject } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";
import { planOverview } from "@/lib/plans/service";
import { assertExportAllowed, exportAllowedFor, PAID_EXPORT_CODE } from "@/lib/plans/access";
import { HttpError } from "@/lib/security/errors";
import { createToken, USER_TOKEN_TTL } from "@/lib/auth/tokens";
import { sampleImage } from "./helpers";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";
import * as projectRoute from "@/app/api/projects/route";
import * as exportRoute from "@/app/api/projects/[id]/export/route";
import * as outputRoute from "@/app/api/outputs/[outputId]/route";

function uniqueEmail(): string {
  return `gate-${randomUUID().slice(0, 8)}@example.com`;
}

function memberRequest(
  url: string,
  userId: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): NextRequest {
  const token = createToken(userId, USER_TOKEN_TTL, Date.now(), "user");
  return new NextRequest(url, {
    ...init,
    headers: { cookie: `ndp_user=${token}`, ...(init.headers ?? {}) },
  });
}

async function memberWithProject() {
  const repos = createRepositories(getDb());
  const user = signup(repos, { email: uniqueEmail(), name: "무료회원", password: "password123" });
  const project = await createProject(repos, getStorage(), {
    ownerKey: user.ownerKey,
    title: "무료 체험 상품",
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [sampleImage("tumbler-front.png")],
  });
  // 내보내기 가능(유료) 경로까지 확인하려면 블록이 있어야 한다.
  const blocks = generateDraft({
    project,
    template: getTemplate(project.templateId),
    photos: repos.photos.list(project.id),
    facts: [],
    factCandidates: [],
    brandKit: null,
    approvedName: project.title,
  });
  repos.blocks.replaceAll(
    project.id,
    blocks.map((block, index) => ({ ...block, id: `${project.id}-b${index}-${block.type}`, projectId: project.id })),
  );
  return { repos, user, project };
}

describe("무료 체험 — 내보내기·다운로드 차단", () => {
  it("무료 플랜(보너스 0)은 내보내기가 잠기고, 유료 플랜·보너스 크레딧은 열린다", async () => {
    const { repos } = await memberWithProject();
    const free = planOverview(repos, "gate-owner-free");
    expect(free.currentPlan.id).toBe("free");
    expect(free.export.allowed).toBe(false);
    expect(exportAllowedFor(free)).toBe(false);

    repos.settings.set("plan:gate-owner-starter", "starter");
    expect(planOverview(repos, "gate-owner-starter").export.allowed).toBe(true);

    repos.settings.set("plan:gate-owner-bonus", "free");
    repos.settings.set("credit-bonus:gate-owner-bonus", "2");
    const bonus = planOverview(repos, "gate-owner-bonus");
    expect(bonus.export.allowed).toBe(true);
    expect(bonus.usage.remaining).toBe(3);
  });

  it("무료 계정은 402 paid_export_required 로 막는다", async () => {
    const { repos } = await memberWithProject();
    try {
      assertExportAllowed(repos, "gate-owner-free");
      throw new Error("차단되지 않았습니다");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(402);
      expect((error as HttpError).code).toBe(PAID_EXPORT_CODE);
      expect((error as HttpError).message).toContain("미리보기와 편집까지만");
    }
  });

  it("내보내기 API 는 무료 회원에게 402, 스타터 회원은 통과시킨다", async () => {
    const { repos, user, project } = await memberWithProject();
    const request = memberRequest(`http://localhost/api/projects/${project.id}/export`, user.id, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "project_json", draft: true }),
    });
    const response = await exportRoute.POST(request, { params: Promise.resolve({ id: project.id }) });
    expect(response.status).toBe(402);
    const payload = (await response.json()) as { code: string };
    expect(payload.code).toBe(PAID_EXPORT_CODE);

    // 스타터로 올리면 같은 요청이 통과한다(JSON 내보내기는 Chromium 없이 만든다).
    repos.settings.set(`plan:${user.ownerKey}`, "starter");
    const allowedRequest = memberRequest(`http://localhost/api/projects/${project.id}/export`, user.id, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "project_json", draft: true }),
    });
    const allowed = await exportRoute.POST(allowedRequest, { params: Promise.resolve({ id: project.id }) });
    expect(allowed.status).toBe(201);
  }, 120_000);

  it("세로 합본(combined) 내보내기도 무료 회원에게는 402 로 막힌다", async () => {
    const { user, project } = await memberWithProject();
    for (const kind of ["combined", "combined_png"]) {
      const request = memberRequest(`http://localhost/api/projects/${project.id}/export`, user.id, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, draft: true }),
      });
      const response = await exportRoute.POST(request, { params: Promise.resolve({ id: project.id }) });
      expect(response.status).toBe(402);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe(PAID_EXPORT_CODE);
    }
  }, 120_000);

  it("출력물 다운로드 API 도 무료 회원에게 402 를 돌려준다", async () => {
    const { repos, user, project } = await memberWithProject();
    repos.outputs.insert({
      id: randomUUID(),
      projectId: project.id,
      kind: "project_json",
      filename: "test.json",
      path: `outputs/${project.id}/test.json`,
      bytes: 10,
      projectVersion: 1,
      templateVersion: "1.0",
      channelPresetId: project.channelPresetId,
      channelVersion: "1.0",
      snapshot: { project: {}, facts: [], blocks: [] } as never,
      createdAt: new Date().toISOString(),
    });
    const output = repos.outputs.list(project.id)[0];
    const request = memberRequest(`http://localhost/api/outputs/${output.id}`, user.id);
    const response = await outputRoute.GET(request, { params: Promise.resolve({ outputId: output.id }) });
    expect(response.status).toBe(402);
    expect(((await response.json()) as { code: string }).code).toBe(PAID_EXPORT_CODE);
  });

  it("같은 기기·IP 에서 무료 체험을 쓴 계정은 무료 1건이 0건이 된다", async () => {
    const { repos } = await memberWithProject();
    const ownerKey = "gate-owner-consumed";
    repos.settings.set(`plan:${ownerKey}`, "free");
    repos.settings.set(`trial-consumed:${ownerKey}`, new Date().toISOString());
    const overview = planOverview(repos, ownerKey);
    expect(overview.usage.limit).toBe(0);
    expect(overview.usage.remaining).toBe(0);
    expect(overview.usage.trialConsumed).toBe(true);
  });
});

describe("비로그인 생성 차단", () => {
  it("POST /api/projects 는 비로그인 요청을 401 login_required 로 막는다", async () => {
    const request = new NextRequest("http://localhost/api/projects", { method: "POST" });
    const response = await projectRoute.POST(request);
    expect(response.status).toBe(401);
    const payload = (await response.json()) as { code: string; error: string };
    expect(payload.code).toBe("login_required");
    expect(payload.error).toContain("로그인 및 이메일 인증");
  });

  it("무료 체험을 이미 쓴 IP 의 회원은 새 상품 생성이 402 trial_already_used 로 막힌다", async () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, { email: uniqueEmail(), name: "재가입", password: "password123" });
    const token = createToken(user.id, USER_TOKEN_TTL, Date.now(), "user");
    const ip = "203.0.113.77";

    // 무료 체험 전에는 본문(사진) 검사까지 진행된다(401·402 아님).
    const before = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      headers: { cookie: `ndp_user=${token}`, "x-real-ip": "203.0.113.90" },
    });
    expect((await projectRoute.POST(before)).status).toBe(400);

    // 같은 IP 에서 이미 무료 체험을 쓴 상태를 만든다.
    const { recordTrialUse, trialSignals } = await import("@/lib/security/trial");
    const probe = new NextRequest("http://localhost/x", { headers: { "x-real-ip": ip } });
    recordTrialUse(repos, trialSignals(probe));

    const request = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      headers: { cookie: `ndp_user=${token}`, "x-real-ip": ip },
    });
    const response = await projectRoute.POST(request);
    expect(response.status).toBe(402);
    expect(((await response.json()) as { code: string }).code).toBe("trial_already_used");
  });
});
