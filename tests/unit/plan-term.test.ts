import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { getDb } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { getStorage } from "@/lib/storage";
import { createProject } from "@/lib/services/projectService";
import { planOverview, spendExtraCredit } from "@/lib/plans/service";
import { PLAN_TERM_DAYS, currentPlanId, grantPaidPlan, readPlanTerm, usagePeriod } from "@/lib/plans/term";
import { applyPaidOrder, createOrder } from "@/lib/services/paymentService";
import { signup, updateMember } from "@/lib/services/authService";
import { watermarkImage } from "@/lib/plans/watermark";

const DAY = 24 * 60 * 60 * 1000;
const sampleBuffer = () => fs.readFileSync(path.join(process.cwd(), "samples", "tumbler-front.png"));
const owner = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

async function newProject(ownerKey: string) {
  const repos = createRepositories(getDb());
  return createProject(repos, getStorage(), {
    ownerKey,
    title: "이용 기간 테스트 상품",
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [{ name: "tumbler-front.png", buffer: sampleBuffer() }],
  });
}

describe("[P1] 결제 요금제 이용 기간(만료)", () => {
  it("결제로 받은 요금제는 30일 뒤 무료로 돌아가고 내보내기도 다시 잠긴다", () => {
    const repos = createRepositories(getDb());
    const ownerKey = owner("term-expire");
    const paidAt = new Date("2026-12-10T03:00:00.000Z");
    const term = grantPaidPlan(repos, ownerKey, "starter", paidAt);
    expect(Date.parse(term.expiresAt) - paidAt.getTime()).toBe(PLAN_TERM_DAYS * DAY);

    const during = planOverview(repos, ownerKey, new Date(paidAt.getTime() + 29 * DAY));
    expect(during.currentPlan.id).toBe("starter");
    expect(during.export.allowed).toBe(true);
    expect(during.planExpiresAt).toBe(term.expiresAt);

    const after = planOverview(repos, ownerKey, new Date(paidAt.getTime() + 30 * DAY + 1000));
    expect(after.currentPlan.id).toBe("free");
    expect(after.export.allowed).toBe(false);
    expect(after.planExpiresAt).toBeNull();
    expect(repos.settings.get(`plan:${ownerKey}`)).toBe("free");
    expect(readPlanTerm(repos, ownerKey)).toBeNull();
  });

  it("같은 요금제를 기간 안에 다시 결제하면 남은 기간 뒤로 30일이 이어 붙는다", () => {
    const repos = createRepositories(getDb());
    const ownerKey = owner("term-renew");
    const first = grantPaidPlan(repos, ownerKey, "starter", new Date("2026-12-10T00:00:00.000Z"));
    const renewed = grantPaidPlan(repos, ownerKey, "starter", new Date("2026-12-25T00:00:00.000Z"));
    expect(renewed.startedAt).toBe(first.startedAt);
    expect(Date.parse(renewed.expiresAt) - Date.parse(first.expiresAt)).toBe(PLAN_TERM_DAYS * DAY);
    expect(currentPlanId(repos, ownerKey, new Date("2027-01-20T00:00:00.000Z"))).toBe("starter");
    expect(currentPlanId(repos, ownerKey, new Date("2027-02-10T00:00:00.000Z"))).toBe("free");
  });

  it("결제 완료 반영(applyPaidOrder)이 이용 기간을 기록한다", () => {
    const repos = createRepositories(getDb());
    const ownerKey = owner("term-order");
    const order = createOrder(repos, { ownerKey, userId: null, itemKind: "plan", itemId: "starter" });
    applyPaidOrder(repos, order);
    const term = readPlanTerm(repos, ownerKey);
    expect(term?.planId).toBe("starter");
    expect(Date.parse(term!.expiresAt)).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(planOverview(repos, ownerKey).currentPlan.id).toBe("starter");
  });

  it("관리자가 직접 지정한 요금제는 만료되지 않는다", () => {
    const repos = createRepositories(getDb());
    const user = signup(repos, {
      email: `term-admin-${randomUUID().slice(0, 8)}@example.com`,
      name: "관리자 지정",
      password: "Passw0rd!!",
    });
    grantPaidPlan(repos, user.ownerKey, "starter", new Date("2026-12-10T00:00:00.000Z"));
    updateMember(repos, user.id, { planId: "pro" });
    expect(readPlanTerm(repos, user.ownerKey)).toBeNull();
    expect(planOverview(repos, user.ownerKey, new Date("2028-01-01T00:00:00.000Z")).currentPlan.id).toBe("pro");
  });

  it("월말에 결제해도 한 번 결제로 두 달 치 건수를 받지 못한다(결제일부터 30일 단위로 센다)", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = owner("term-period");
    const paidAt = new Date(Date.now() - 2 * DAY);
    grantPaidPlan(repos, ownerKey, "starter", paidAt);
    await newProject(ownerKey);
    await newProject(ownerKey);
    expect(planOverview(repos, ownerKey).usage.remaining).toBe(8);

    // 달력 월이 바뀌어도 같은 30일 주기 안이면 사용량은 그대로다.
    const sameTermNextMonth = new Date(paidAt.getTime() + 25 * DAY);
    expect(usagePeriod(repos, ownerKey, sameTermNextMonth).key).toBe(usagePeriod(repos, ownerKey).key);
    expect(planOverview(repos, ownerKey, sameTermNextMonth).usage.remaining).toBe(8);

    // 이어서 결제한 다음 30일 주기에는 새로 10건.
    grantPaidPlan(repos, ownerKey, "starter", new Date(paidAt.getTime() + 20 * DAY));
    const nextTerm = new Date(paidAt.getTime() + 31 * DAY);
    expect(planOverview(repos, ownerKey, nextTerm).currentPlan.id).toBe("starter");
    expect(planOverview(repos, ownerKey, nextTerm).usage.remaining).toBe(10);
  });
});

describe("[P2] 재생성 크레딧 — 프로젝트를 지워도 남은 건수가 되살아나지 않는다", () => {
  it("삭제 뒤에도 남은 건수(재생성 가능 여부의 기준)가 그대로다", async () => {
    const repos = createRepositories(getDb());
    const ownerKey = owner("regen-delete");
    repos.settings.set(`plan:${ownerKey}`, "starter");
    const projects = [];
    for (let index = 0; index < 3; index += 1) projects.push(await newProject(ownerKey));
    spendExtraCredit(repos, ownerKey, 7);
    expect(planOverview(repos, ownerKey).usage.remaining).toBe(0);

    for (const project of projects) repos.projects.remove(project.id);
    expect(planOverview(repos, ownerKey).usage.remaining).toBe(0);
  });
});

describe("[P2] 워터마크 강화", () => {
  it("이미지 전체에 촘촘히 깔린다 — 화면을 6×6 으로 나눈 모든 칸이 원본과 달라진다", async () => {
    const original = sampleBuffer();
    const marked = await watermarkImage(original, "image/png");
    const a = await sharp(original).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(marked.buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(b.info.width).toBe(a.info.width);
    expect(b.info.height).toBe(a.info.height);
    const { width, height, channels } = a.info;
    const grid = 6;
    for (let gy = 0; gy < grid; gy += 1) {
      for (let gx = 0; gx < grid; gx += 1) {
        let changed = 0;
        const x0 = Math.floor((gx * width) / grid);
        const x1 = Math.floor(((gx + 1) * width) / grid);
        const y0 = Math.floor((gy * height) / grid);
        const y1 = Math.floor(((gy + 1) * height) / grid);
        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const offset = (y * width + x) * channels;
            if (Math.abs(a.data[offset] - b.data[offset]) > 12) changed += 1;
          }
        }
        expect(changed, `칸 (${gx},${gy})`).toBeGreaterThan(40);
      }
    }
  });
});
