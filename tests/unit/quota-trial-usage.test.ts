import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { getDb } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { getStorage, storageKeys } from "@/lib/storage";
import { createProject } from "@/lib/services/projectService";
import { createBatchJob, runBatchRows } from "@/lib/batch/service";
import { extraCreditsUsed, planOverview, spendExtraCredit } from "@/lib/plans/service";
import { projectsUsedThisMonth } from "@/lib/plans/usage";
import { BATCH_PAID_ONLY_CODE, INSUFFICIENT_CREDITS_CODE } from "@/lib/plans/quota";
import { watermarkImage, WATERMARK_TEXT, watermarkTileSvg } from "@/lib/plans/watermark";
import { HttpError } from "@/lib/security/errors";
import { createToken, USER_TOKEN_TTL } from "@/lib/auth/tokens";
import { signup, publicUser, loginWithGoogle } from "@/lib/services/authService";
import { login as loginUser } from "@/lib/services/authService";
import {
  DEVICE_COOKIE,
  TRIAL_USED_PREFIX,
  hasUsedTrial,
  isTrialConsumed,
  recordTrialUse,
  trialSignals,
} from "@/lib/security/trial";
import { canonicalEmail, isDisposableEmail } from "@/lib/security/emailGuard";
import * as projectsRoute from "@/app/api/projects/route";
import * as photoRoute from "@/app/api/projects/[id]/files/photos/[photoId]/route";
import * as loginRoute from "@/app/api/auth/login/route";
import nextConfig from "../../next.config";

const sampleBuffer = () => fs.readFileSync(path.join(process.cwd(), "samples", "tumbler-front.png"));

function uniqueEmail(prefix = "quota"): string {
  return `${prefix}-${randomUUID().slice(0, 8)}@example.com`;
}

function memberCookie(userId: string): string {
  return `ndp_user=${createToken(userId, USER_TOKEN_TTL, Date.now(), "user")}`;
}

function makeRequest(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new NextRequest(url, { ...init, headers: init.headers ?? {} });
}

async function newProject(ownerKey: string) {
  const repos = createRepositories(getDb());
  return createProject(repos, getStorage(), {
    ownerKey,
    title: "사용량 테스트 상품",
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [{ name: "tumbler-front.png", buffer: sampleBuffer() }],
  });
}

const CSV_HEAD = "SKU,상품명,브랜드,카테고리,규격";

function csvRows(count: number): string {
  const rows = Array.from({ length: count }, (_, index) => `B-${index + 1},일괄 상품 ${index + 1},이음,생활용품,500mL`);
  return [CSV_HEAD, ...rows].join("\n");
}

function batchPhotos(count: number) {
  return Array.from({ length: count }, (_, index) => ({ name: `B-${index + 1}.png`, buffer: sampleBuffer() }));
}

describe("[P0] 일괄 제작 무료 체험·잔여 건수 우회 차단", () => {
  it("무료 체험 회원은 일괄 작업 생성이 402 batch_requires_paid_plan 으로 막힌다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `batch-free-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`plan:${ownerKey}`, "free");

    try {
      await createBatchJob(repos, {
        ownerKey,
        name: "무료 우회 시도",
        fileName: "products.csv",
        fileBuffer: Buffer.from(csvRows(3), "utf8"),
        photos: batchPhotos(3),
      });
      throw new Error("차단되지 않았습니다");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(402);
      expect((error as HttpError).code).toBe(BATCH_PAID_ONLY_CODE);
    }
    // 차단된 요청은 어떤 프로젝트도 만들지 않는다.
    expect(repos.projects.listByOwner(ownerKey)).toHaveLength(0);
  });

  it("무료 체험 회원이 일괄 실행을 불러도 402 로 막힌다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `batch-free-run-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`plan:${ownerKey}`, "pro");

    // 유료로 만들던 중 플랜이 내려간 상황(운영자가 free 로 바꿈)을 흉내 낸다.
    const { job } = await createBatchJob(repos, {
      ownerKey,
      name: "실행 차단",
      fileName: "products.csv",
      fileBuffer: Buffer.from(csvRows(2), "utf8"),
      photos: batchPhotos(2),
    });
    repos.settings.set(`plan:${ownerKey}`, "free");

    try {
      await runBatchRows(repos, ownerKey, job.id, null, getStorage());
      throw new Error("차단되지 않았습니다");
    } catch (error) {
      expect((error as HttpError).status).toBe(402);
      expect((error as HttpError).code).toBe(BATCH_PAID_ONLY_CODE);
    }
    expect(repos.projects.listByOwner(ownerKey)).toHaveLength(0);
  });

  it("남은 건수보다 많은 행을 요청하면 402 insufficient_credits 로 막힌다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `batch-over-${randomUUID().slice(0, 8)}`;
    // 스타터는 월 10건.
    repos.settings.set(`plan:${ownerKey}`, "starter");

    try {
      await createBatchJob(repos, {
        ownerKey,
        name: "한도 초과",
        fileName: "products.csv",
        fileBuffer: Buffer.from(csvRows(11), "utf8"),
        photos: batchPhotos(2),
      });
      throw new Error("차단되지 않았습니다");
    } catch (error) {
      expect((error as HttpError).status).toBe(402);
      expect((error as HttpError).code).toBe(INSUFFICIENT_CREDITS_CODE);
    }
  });

  it("일괄 실행으로 만든 프로젝트가 사용량·체험 기록에 정확히 남는다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `batch-usage-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`plan:${ownerKey}`, "starter");

    const { job } = await createBatchJob(repos, {
      ownerKey,
      name: "사용량 기록",
      fileName: "products.csv",
      fileBuffer: Buffer.from(csvRows(2), "utf8"),
      photos: batchPhotos(2),
    });
    const result = await runBatchRows(repos, ownerKey, job.id, null, getStorage());
    const created = result.rows.filter((row) => row.status === "succeeded");
    expect(created).toHaveLength(2);

    const overview = planOverview(repos, ownerKey);
    expect(overview.usage.projects).toBe(2);
    expect(overview.usage.remaining).toBe(8);

    // 만든 프로젝트를 모두 지워도 사용 건수는 되돌아가지 않는다.
    for (const row of created) {
      repos.projects.remove(row.projectId!);
    }
    expect(planOverview(repos, ownerKey).usage.projects).toBe(2);
    expect(planOverview(repos, ownerKey).usage.remaining).toBe(8);
  }, 120_000);
});

describe("[P1] 삭제해도 복구되지 않는 영속 사용량", () => {
  it("프로젝트를 지워도 이번 달 사용 건수가 유지된다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `usage-owner-${randomUUID().slice(0, 8)}`;

    const project = await newProject(ownerKey);
    expect(planOverview(repos, ownerKey).usage.projects).toBe(1);

    repos.projects.remove(project.id);
    const after = planOverview(repos, ownerKey);
    expect(after.usage.projects).toBe(1);
    // 무료 체험 1건을 이미 채웠으므로 남은 건수는 0.
    expect(after.usage.remaining).toBe(0);
    expect(after.usage.trialConsumed).toBe(true);

    // 생성 → 삭제를 반복해도 0으로 돌아가지 않는다.
    const again = await newProject(ownerKey);
    repos.projects.remove(again.id);
    expect(planOverview(repos, ownerKey).usage.projects).toBe(2);
  });

  it("기존 데이터는 남아 있는 이번 달 프로젝트 수로 보정된다(과거 데이터 보존)", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `usage-legacy-${randomUUID().slice(0, 8)}`;

    await newProject(ownerKey);
    await newProject(ownerKey);
    // 마이그레이션 전에 만든 프로젝트만 있고 카운터가 없는 상태를 흉내 낸다.
    const month = new Date().toISOString().slice(0, 7);
    repos.usage.raise(ownerKey, month, "projects", 0);
    expect(projectsUsedThisMonth(repos, ownerKey)).toBe(2);
  });

  it("재생성 크레딧은 월별로 나뉘어 지난달 사용분이 넘어오지 않는다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `usage-credit-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`plan:${ownerKey}`, "starter");

    const november = new Date("2026-11-20T00:00:00.000Z");
    const december = new Date("2026-12-10T00:00:00.000Z");
    spendExtraCredit(repos, ownerKey, 3, november);
    expect(extraCreditsUsed(repos, ownerKey, november)).toBe(3);
    expect(extraCreditsUsed(repos, ownerKey, december)).toBe(0);
    expect(planOverview(repos, ownerKey, december).usage.extraCredits).toBe(0);

    spendExtraCredit(repos, ownerKey, 1, december);
    expect(extraCreditsUsed(repos, ownerKey, december)).toBe(1);
    expect(extraCreditsUsed(repos, ownerKey, november)).toBe(3);
    expect(planOverview(repos, ownerKey, december).usage.remaining).toBe(9);
  });

  it("월 구분이 없던 예전 크레딧 기록은 그 기록이 쌓인 달(2026-12)로 한 번만 옮긴다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `usage-credit-legacy-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`credit-extra:${ownerKey}`, "2");
    const december = new Date("2026-12-20T00:00:00.000Z");

    expect(extraCreditsUsed(repos, ownerKey, december)).toBe(2);
    expect(repos.settings.get(`credit-extra:${ownerKey}`)).toBeNull();
    expect(extraCreditsUsed(repos, ownerKey, december)).toBe(2);
    // 다음 달에는 넘어오지 않는다.
    expect(extraCreditsUsed(repos, ownerKey, new Date("2027-01-05T00:00:00.000Z"))).toBe(0);
  });

  it("예전 크레딧 기록을 다음 달 이후에 처음 읽으면 새 달 사용량으로 잡지 않고 버린다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = `usage-credit-legacy-late-${randomUUID().slice(0, 8)}`;
    repos.settings.set(`plan:${ownerKey}`, "starter");
    repos.settings.set(`credit-extra:${ownerKey}`, "4");
    const january = new Date("2027-01-05T00:00:00.000Z");

    expect(extraCreditsUsed(repos, ownerKey, january)).toBe(0);
    expect(repos.settings.get(`credit-extra:${ownerKey}`)).toBeNull();
    expect(planOverview(repos, ownerKey, january).usage.remaining).toBe(10);
  });
});

describe("[P1] 계정 자체 무료 체험 소진 + 유료 회원 IP 기록 제외", () => {
  it("무료 체험 프로젝트를 만들면 계정(trial-used)에도 소진이 남아, 새 기기·IP 로 로그인해도 무료 1건이 없다", async () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, { email: uniqueEmail("trial"), name: "체험회원", password: "password1234" });

    expect(isTrialConsumed(repos, user.ownerKey)).toBe(false);
    const project = await newProject(user.ownerKey);
    expect(repos.settings.get(`${TRIAL_USED_PREFIX}${user.ownerKey}`)).toBeTruthy();
    expect(isTrialConsumed(repos, user.ownerKey)).toBe(true);

    // 프로젝트를 지우고, 기기 쿠키·IP 신호가 전혀 없는 새 브라우저에서 다시 확인한다.
    repos.projects.remove(project.id);
    const clean = planOverview(repos, user.ownerKey).usage;
    expect(clean.limit).toBe(0);
    expect(clean.remaining).toBe(0);
    expect(clean.trialConsumed).toBe(true);
  });

  it("유료 회원(starter·보너스)의 생성은 IP 체험 기록을 남기지 않는다", async () => {
    const repos = createRepositories(getDb());
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
    const probe = makeRequest("http://localhost/x", { headers: { "x-real-ip": ip } });
    const signals = trialSignals(probe);

    // 스타터 회원은 프로젝트를 만들어도 같은 사무실 IP 가 체험 소진으로 남지 않는다.
    const paid = signup(repos, { email: uniqueEmail("paid"), name: "유료회원", password: "password1234" });
    repos.settings.set(`plan:${paid.ownerKey}`, "starter");
    await newProject(paid.ownerKey);
    expect(hasUsedTrial(repos, signals)).toBe(false);
    expect(isTrialConsumed(repos, paid.ownerKey)).toBe(false);

    // 무료 회원이 만들면 같은 IP 가 체험 소진으로 남는다.
    const free = signup(repos, { email: uniqueEmail("free"), name: "무료회원", password: "password1234" });
    const created = await newProject(free.ownerKey);
    const response = await projectsRoute.POST(
      new NextRequest("http://localhost/api/projects", {
        method: "POST",
        headers: { cookie: memberCookie(free.id), "x-real-ip": ip },
      }),
    );
    // 이미 무료 1건을 썼으므로 여기서는 본문 검사 전에 402 로 막힌다.
    expect(response.status).toBe(402);
    expect(repos.projects.listByOwner(free.ownerKey)).toHaveLength(1);
    expect(created.ownerKey).toBe(free.ownerKey);
  });

  it("유료 회원이 만든 프로젝트는 기기 체험 기록 없이도 유지된다(무료 체험 소진 안 됨)", async () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, { email: uniqueEmail("bonus"), name: "보너스회원", password: "password1234" });
    repos.settings.set(`credit-bonus:${user.ownerKey}`, "3");
    await newProject(user.ownerKey);
    expect(isTrialConsumed(repos, user.ownerKey)).toBe(false);
    expect(planOverview(repos, user.ownerKey).export.allowed).toBe(true);
  });

  it("로그인 API 응답이 ndp_device 쿠키를 발급하고, 이미 체험한 기기면 계정 소진을 기록한다", async () => {
    const repos = createRepositories(getDb());
    const email = uniqueEmail("login");
    const user = signup(repos, { email, name: "로그인회원", password: "password1234" });
    loginUser(repos, { email, password: "password1234" });

    const deviceId = "unitdevice0123456789abcdef";
    const planted = makeRequest("http://localhost/api/auth/login", {
      headers: { "x-real-ip": "198.51.100.44", cookie: `${DEVICE_COOKIE}=${deviceId}` },
    });
    recordTrialUse(repos, trialSignals(planted), new Date(), { account: true, ownerKey: user.ownerKey });
    repos.settings.remove(`${TRIAL_USED_PREFIX}${user.ownerKey}`);

    const request = new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "198.51.100.44" },
      body: JSON.stringify({ email, password: "password1234" }),
    });
    const response = await loginRoute.POST(request);
    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(DEVICE_COOKIE);
    // 같은 기기(쿠키 없이도 IP 로 판정)에서 이미 체험했으므로 이 계정도 소진된다.
    expect(isTrialConsumed(repos, user.ownerKey)).toBe(true);
  });
});

describe("[P1] 무료 체험 미리보기 이미지 서버 워터마크", () => {
  async function projectWithAiCut(ownerKey: string) {
    const repos = createRepositories(getDb());
    const project = await createProject(repos, getStorage(), {
      ownerKey,
      title: "워터마크 상품",
      templateId: "living",
      channelPresetId: "naver_smartstore",
      files: [{ name: "tumbler-front.png", buffer: sampleBuffer() }],
    });
    const photo = repos.photos.list(project.id)[0];
    const aiPhoto = {
      ...photo,
      id: randomUUID(),
      role: "hero" as const,
      roleSource: "ai" as const,
      originalName: "ai-hero.png",
      mime: "image/png",
      provider: "unit",
    };
    await getStorage().put(storageKeys.original(project.id, aiPhoto.id, "png"), sampleBuffer());
    repos.photos.insert(aiPhoto);
    return { repos, project, aiPhoto };
  }

  it("워터마크 이미지는 원본과 다른 바이트이고 문구가 들어간다", async () => {
    const original = await sharp(sampleBuffer()).png().toBuffer();
    const marked = await watermarkImage(original, "image/png", { cacheKey: `unit:${randomUUID()}` });
    expect(marked.mime).toBe("image/png");
    expect(marked.buffer.equals(original)).toBe(false);
    const meta = await sharp(marked.buffer).metadata();
    const source = await sharp(original).metadata();
    expect(meta.width).toBe(source.width);
    expect(watermarkTileSvg(320, 198)).toContain(WATERMARK_TEXT);
  });

  it("무료 회원의 AI 컷은 워터마크로, 유료 회원은 원본 그대로 내려간다", async () => {
    const { repos, project, aiPhoto } = await projectWithAiCut(`wm-owner-${randomUUID().slice(0, 8)}`);
    const user = signup(repos, { email: uniqueEmail("wm"), name: "워터마크회원", password: "password1234" });
    // 위 프로젝트를 이 회원 소유로 옮겨 세션 기준 소유자와 맞춘다.
    const owned = await createProject(repos, getStorage(), {
      ownerKey: user.ownerKey,
      title: "워터마크 상품",
      templateId: "living",
      channelPresetId: "naver_smartstore",
      files: [{ name: "tumbler-front.png", buffer: sampleBuffer() }],
    });
    const basePhoto = repos.photos.list(owned.id)[0];
    const aiOwned = { ...basePhoto, id: randomUUID(), role: "hero" as const, roleSource: "ai" as const, mime: "image/png" };
    const originalBytes = await sharp(sampleBuffer()).png().toBuffer();
    await getStorage().put(storageKeys.original(owned.id, aiOwned.id, "png"), originalBytes);
    repos.photos.insert(aiOwned);

    const freeResponse = await photoRoute.GET(
      new NextRequest(`http://localhost/api/projects/${owned.id}/files/photos/${aiOwned.id}`, {
        headers: { cookie: memberCookie(user.id) },
      }),
      { params: Promise.resolve({ id: owned.id, photoId: aiOwned.id }) },
    );
    expect(freeResponse.status).toBe(200);
    expect(freeResponse.headers.get("x-ndp-watermark")).toBe("free-trial");
    const freeBytes = Buffer.from(await freeResponse.arrayBuffer());
    expect(freeBytes.equals(originalBytes)).toBe(false);

    // 유료 요금제로 올리면 원본 그대로 내려간다.
    repos.settings.set(`plan:${user.ownerKey}`, "starter");
    const paidResponse = await photoRoute.GET(
      new NextRequest(`http://localhost/api/projects/${owned.id}/files/photos/${aiOwned.id}`, {
        headers: { cookie: memberCookie(user.id) },
      }),
      { params: Promise.resolve({ id: owned.id, photoId: aiOwned.id }) },
    );
    expect(paidResponse.status).toBe(200);
    expect(paidResponse.headers.get("x-ndp-watermark")).toBeNull();
    const paidBytes = Buffer.from(await paidResponse.arrayBuffer());
    expect(paidBytes.equals(originalBytes)).toBe(true);
    expect(project.id).toBeTruthy();
    expect(aiPhoto.id).toBeTruthy();
  }, 60_000);

  it("무료 회원이 올린 원본 사진(roleSource suggested)은 워터마크하지 않는다", async () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, { email: uniqueEmail("own"), name: "원본회원", password: "password1234" });
    const project = await createProject(repos, getStorage(), {
      ownerKey: user.ownerKey,
      title: "내 사진",
      templateId: "living",
      channelPresetId: "naver_smartstore",
      files: [{ name: "tumbler-front.png", buffer: sampleBuffer() }],
    });
    const photo = repos.photos.list(project.id)[0];
    const response = await photoRoute.GET(
      new NextRequest(`http://localhost/api/projects/${project.id}/files/photos/${photo.id}`, {
        headers: { cookie: memberCookie(user.id) },
      }),
      { params: Promise.resolve({ id: project.id, photoId: photo.id }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-ndp-watermark")).toBeNull();
  });
});

describe("[P1/P2] 가입·노출 보강", () => {
  it("일회용 메일 도메인 목록이 1secmail·mail.tm 계열까지 막고, 실제 메일은 통과시킨다", () => {
    for (const domain of [
      "1secmail.com",
      "1secmail.org",
      "1secmail.net",
      "wwjmp.com",
      "esiix.com",
      "mail.tm",
      "mail.gw",
      "emailondeck.com",
      "tempail.com",
      "burnermail.io",
      "fakeinbox.com",
      "sharklasers.com",
      "guerrillamailblock.com",
    ]) {
      expect(isDisposableEmail(`seller@${domain}`), domain).toBe(true);
    }
    for (const domain of ["gmail.com", "naver.com", "daum.net", "kakao.com", "outlook.com", "example.com"]) {
      expect(isDisposableEmail(`seller@${domain}`), domain).toBe(false);
    }
  });

  it("Google 로그인도 점·플러스·googlemail 변형으로 새 계정(무료 체험 중복)을 만들지 못한다", () => {
    const repos = createRepositories(getDb());
    const local = `unit${randomUUID().slice(0, 6).replace(/[^a-z0-9]/g, "")}`;
    const base = `${local}@gmail.com`;
    const existing = signup(repos, { email: base, name: "구글", password: "password1234" });
    const dotted = `${local.slice(0, 2)}.${local.slice(2)}@googlemail.com`;

    // 같은 주소로는 기존 계정에 정상 로그인된다.
    const same = loginWithGoogle(repos, { email: base });
    expect(same.created).toBe(false);
    expect(same.user.id).toBe(existing.id);

    // 변형 주소(점 + googlemail.com)는 정규화하면 같은 메일함이므로 새 계정을 만들지 못한다.
    expect(canonicalEmail(dotted)).toBe(existing.email);
    try {
      loginWithGoogle(repos, { email: dotted });
      throw new Error("차단되지 않았습니다");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).code).toBe("google_email_variant");
    }
    expect(repos.users.list().filter((user) => user.email === dotted)).toHaveLength(0);
  });

  it("가입·로그인 응답에 ownerKey 가 노출되지 않는다", () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, { email: uniqueEmail("public"), name: "공개회원", password: "password1234" });
    const payload = publicUser(user) as unknown as Record<string, unknown>;
    expect(payload.ownerKey).toBeUndefined();
    expect(JSON.stringify(payload)).not.toContain(user.ownerKey);
  });

  it("/api/:path* 규칙이 /api/admin/:path* 의 noindex, nofollow 를 덮어쓰지 않는다", async () => {
    const headerRules = (await nextConfig.headers!()) as { source: string; headers: { key: string; value: string }[] }[];
    const sources = headerRules.map((rule) => rule.source);
    expect(sources.indexOf("/api/:path*")).toBeLessThan(sources.indexOf("/api/admin/:path*"));
    const adminRule = headerRules.find((rule) => rule.source === "/api/admin/:path*")!;
    expect(adminRule.headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex, nofollow" });
  });
});
