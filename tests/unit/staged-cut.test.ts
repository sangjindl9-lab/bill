import crypto from "node:crypto";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createStagedCut } from "@/lib/services/stagedCutService";
import { externalBgProvider, localBgProvider } from "@/lib/photos/background";
import { getStorage, storageKeys } from "@/lib/storage";
import { makeProject, testContext } from "./helpers";

function hash(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

describe("2차 — 연출 컷(배경 정리·스튜디오 합성)", () => {
  it("로컬 Sharp 는 원본을 바꾸지 않고 연출 컷 파생본을 만든다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    const photo = repos.photos.list(project.id)[0];
    const storage = getStorage();
    const ext = photo.mime === "image/png" ? "png" : "jpg";
    const originalKey = storageKeys.original(project.id, photo.id, ext);
    const before = await storage.get(originalKey);
    const beforeHash = hash(before);

    const result = await createStagedCut(repos, project, photo, {
      mode: "studio_gradient",
      color: "#f4f1ea",
      gradientTo: "#dcd5c7",
      paddingPct: 10,
      shadow: true,
      providerId: "local_sharp",
    });

    expect(result.derivative.kind).toBe("staged");
    expect(result.derivative.staged).toBe(true);
    expect(result.derivative.label).toContain("연출 컷");
    expect(result.derivative.provider).toBe("local_sharp");
    expect(result.derivative.params.mode).toBe("studio_gradient");
    expect(result.derivative.width).toBe(1200);
    expect(result.derivative.height).toBe(1200);
    expect(result.estimateKrw).toBe(0);
    expect(result.chargedKrw).toBe(0);
    expect(result.notes.join(" ")).toContain("원본 사진은 변경되지 않았");

    const after = await storage.get(originalKey);
    expect(hash(after)).toBe(beforeHash);
    expect(storage.exists(storageKeys.derivative(project.id, result.derivative.id))).toBe(true);
  }, 60_000);

  it("배경 정리 모드는 투명 PNG 를 만든다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    const photo = repos.photos.list(project.id)[0];
    const result = await createStagedCut(repos, project, photo, { mode: "remove_bg", providerId: "local_sharp" });
    const meta = await sharp(await getStorage().get(storageKeys.derivative(project.id, result.derivative.id))).metadata();
    expect(meta.format).toBe("png");
    expect(meta.hasAlpha).toBe(true);
  }, 60_000);

  it("외부 이미지 생성은 예상 비용만 계산하고 호출하지 않는다", async () => {
    expect(localBgProvider.estimateCostKrw()).toBe(0);
    expect(externalBgProvider.estimateCostKrw()).toBe(120);
    await expect(
      externalBgProvider.render(Buffer.from("not-an-image"), { mode: "studio_solid" }),
    ).rejects.toThrow(/외부 이미지 생성 어댑터가 설정되지 않았습니다/);
  });

  it("외부 제공자를 고르면 예산 0원에서는 예약 전에 막힌다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    const photo = repos.photos.list(project.id)[0];
    await expect(
      createStagedCut(repos, project, photo, { mode: "studio_solid", providerId: "external_image", maxCostKrw: 0 }),
    ).rejects.toMatchObject({ code: "cost_cap_too_low" });
    expect(repos.derivatives.list(project.id)).toHaveLength(0);
    expect(repos.aiRuns.listByProject(project.id).filter((run) => run.kind === "image_bg")).toHaveLength(0);
  });
});
