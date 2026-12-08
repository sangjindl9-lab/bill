import { describe, expect, it } from "vitest";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";
import { approveProject, loadBundle } from "@/lib/services/projectService";
import { publishChecklist, publishProject, rollbackPublish } from "@/lib/publish/service";
import { planOverview } from "@/lib/plans/service";
import { createNotification, listNotifications, markNotificationRead } from "@/lib/notifications/service";
import type { Actor } from "@/lib/team/permissions";
import { can, requirePermission } from "@/lib/team/permissions";
import { changeMemberRole, inviteMember, listTeam, recordApproval } from "@/lib/team/service";
import { approveFact, makeProject, testContext } from "./helpers";

const worker: Actor = { role: "worker", name: "작업자A", owner: false };
const reviewer: Actor = { role: "reviewer", name: "검수자B", owner: false };
const admin: Actor = { role: "admin", name: "관리자C", owner: false };

async function approvedProject() {
  const { project, repos } = await makeProject({ photos: 1, title: "게시 테스트 텀블러" });
  approveFact(repos, project, "sku", "SKU", "PUB-001");
  approveFact(repos, project, "name", "상품명", "게시 테스트 텀블러");
  approveFact(repos, project, "category", "카테고리", "생활용품 > 텀블러");
  const facts = repos.facts.list(project.id);
  const blocks = generateDraft({
    project,
    template: getTemplate(project.templateId),
    photos: repos.photos.list(project.id),
    facts,
    factCandidates: [],
    brandKit: null,
    approvedName: "게시 테스트 텀블러",
  });
  repos.blocks.replaceAll(
    project.id,
    blocks.map((block, index) => ({ ...block, id: `${project.id}-b${index}`, projectId: project.id })),
  );
  approveProject(repos, repos.projects.get(project.id)!);
  return { project: repos.projects.get(project.id)!, repos };
}

describe("3차 — 팀 권한", () => {
  it("작업자는 승인·반려·팀 관리를 할 수 없다", () => {
    expect(can(worker, "edit")).toBe(true);
    expect(can(worker, "approve")).toBe(false);
    expect(can(worker, "reject")).toBe(false);
    expect(can(worker, "manage_team")).toBe(false);
    expect(() => requirePermission(worker, "approve")).toThrow(/작업자/);
    expect(can(reviewer, "approve")).toBe(true);
    expect(can(reviewer, "manage_team")).toBe(false);
    expect(can(admin, "manage_team")).toBe(true);
  });

  it("팀 초대·역할 변경이 기록된다", () => {
    const { repos } = testContext();
    const ownerKey = `team-${Date.now()}`;
    const members = listTeam(repos, ownerKey);
    expect(members.some((member) => member.role === "admin")).toBe(true);
    const invited = inviteMember(repos, ownerKey, { name: "김검수", email: "rev@example.com", role: "worker" });
    expect(invited.status).toBe("invited");
    expect(() => inviteMember(repos, ownerKey, { name: "중복", email: "rev@example.com", role: "reviewer" })).toThrow(
      /이미 팀에 있는/,
    );
    changeMemberRole(repos, ownerKey, invited.id, "reviewer", admin);
    expect(repos.team.get(invited.id)?.role).toBe("reviewer");
    const logs = repos.approvals.listByOwner(ownerKey);
    expect(logs[0].action).toBe("role_change");
    recordApproval(repos, null, ownerKey, reviewer, "approve", "프로젝트 없음 로그");
    expect(repos.approvals.listByOwner(ownerKey)).toHaveLength(2);
  });
});

describe("3차 — 게시(샌드박스)·이력·복원", () => {
  it("체크리스트가 모두 통과해야 게시되고, 이력에서 복원할 수 있다", async () => {
    const { project, repos } = await approvedProject();
    const checklist = publishChecklist(repos, project);
    expect(checklist.every((item) => item.ok)).toBe(true);

    const published = await publishProject(repos, project, reviewer, {
      channel: "naver_smartstore",
      mode: "sandbox",
      acknowledged: true,
    });
    expect(published.history.mode).toBe("sandbox");
    expect(published.history.status).toBe("published");
    expect(published.history.snapshot.blocks.length).toBeGreaterThan(0);
    expect(published.message).toContain("실제 쇼핑몰에는 전송하지 않았습니다");

    const hero = repos.blocks.list(project.id).find((block) => block.type === "hero")!;
    repos.blocks.update(project.id, hero.id, {
      recheck: false,
    });
    const beforeRollback = loadBundle(repos, repos.projects.get(project.id)!).blocks.find(
      (block) => block.id === hero.id,
    );
    if (beforeRollback && beforeRollback.type === "hero") {
      repos.blocks.update(project.id, hero.id, {
        data: { ...beforeRollback.data, heading: "복원 후에는 사라질 문구" },
      });
    }

    const restored = rollbackPublish(repos, repos.projects.get(project.id)!, reviewer, published.history.id);
    expect(restored.status).toBe("rolled_back");
    const heroAfter = repos.blocks.list(project.id).find((block) => block.type === "hero");
    expect(heroAfter && heroAfter.type === "hero" ? heroAfter.data.heading : "").not.toBe("복원 후에는 사라질 문구");
    expect(repos.projects.get(project.id)?.status).toBe("needs_review");
  });

  it("라이브 게시는 공식 자격증명이 없으면 차단되고 미검증임을 알린다", async () => {
    const { project, repos } = await approvedProject();
    await expect(
      publishProject(repos, project, reviewer, { channel: "coupang", mode: "live", acknowledged: true }),
    ).rejects.toMatchObject({ code: "channel_not_connected" });
  });

  it("승인 전에는 게시 체크리스트가 막고, 작업자는 게시 권한이 없다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "미승인" });
    const checklist = publishChecklist(repos, project);
    expect(checklist.find((item) => item.key === "approved")?.ok).toBe(false);
    await expect(
      publishProject(repos, project, reviewer, { channel: "coupang", mode: "sandbox", acknowledged: true }),
    ).rejects.toMatchObject({ code: "publish_checklist_failed" });
    expect(() => requirePermission(worker, "publish")).toThrow(/게시/);
  });
});

describe("3차 — 알림·사용량", () => {
  it("알림 생성·읽음 처리가 동작한다", () => {
    const { repos } = testContext();
    const ownerKey = `notif-${Date.now()}`;
    createNotification(repos, {
      ownerKey,
      projectId: null,
      kind: "batch_completed",
      title: "일괄 제작 완료",
      body: "3건 완료",
    });
    const first = listNotifications(repos, ownerKey);
    expect(first.unread).toBe(1);
    expect(first.notifications[0].kind).toBe("batch_completed");
    const after = markNotificationRead(repos, ownerKey, "all");
    expect(after.unread).toBe(0);
  });

  it("요금제는 월 사용량과 포함 건수를 비교하고 결제는 비활성이다", async () => {
    const { repos } = testContext();
    const ownerKey = `plan-${Date.now()}`;
    await makeProject({ photos: 1 });
    // makeProject 는 소유자가 다르므로 직접 프로젝트를 만든다.
    repos.projects.create({
      id: `plan-project-${Date.now()}`,
      ownerKey,
      title: "플랜 테스트",
      status: "draft",
      templateId: "living",
      channelPresetId: "naver_smartstore",
      brandKitId: null,
      dismissedIssues: [],
      approvedAt: null,
      downloadedAt: null,
    });
    const overview = planOverview(repos, ownerKey);
    expect(overview.currentPlan.id).toBe("free");
    expect(overview.usage.projects).toBe(1);
    expect(overview.usage.limit).toBe(1);
    expect(overview.billing.enabled).toBe(false);
    repos.settings.set(`plan:${ownerKey}`, "starter");
    const starter = planOverview(repos, ownerKey);
    expect(starter.currentPlan.id).toBe("starter");
    expect(starter.usage.limit).toBe(10);
    expect(starter.billing.overagePolicy).toContain("자동 결제하지 않습니다");
    expect(starter.creditPacks.map((pack) => pack.priceKrw)).toEqual([2_500, 19_000]);
  });
});
