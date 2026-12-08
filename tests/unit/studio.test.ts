import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { getTemplate } from "@/lib/domain/templates";
import { generateDraft } from "@/lib/draft";
import { extractPaletteCandidates } from "@/lib/photos/palette";
import { applyPalette } from "@/lib/services/assetService";
import { makeMotionGif } from "@/lib/photos/motion";
import { runChatEdit } from "@/lib/ai/chatEdit";
import { makeProject } from "./helpers";

async function sample(colors: { r: number; g: number; b: number }, width = 640, height = 800): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: colors } }).png().toBuffer();
}

describe("레퍼런스 색감 추출", () => {
  it("이미지의 대표 색을 뽑아 팔레트로 만든다", async () => {
    const image = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#e8dcc8" } })
      .composite([{ input: await sample({ r: 190, g: 60, b: 40 }, 120, 120), left: 20, top: 20 }])
      .png()
      .toBuffer();

    const candidates = await extractPaletteCandidates(image);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].color).toMatch(/^#[0-9a-f]{6}$/);
    expect(candidates.some((item) => item.color === "#e8dcc8" || item.color === "#e8dcc9")).toBe(true);

    const { project, repos } = await makeProject({ photos: 1, title: "팔레트 테스트" });
    applyPalette(repos, project, {
      primary: "#a03c28",
      accent: "#c8874a",
      background: "#f3ead9",
      text: "#1d1b18",
      mood: "따뜻한",
    });
    expect(repos.projects.get(project.id)?.palette?.background).toBe("#f3ead9");
    expect(repos.projects.get(project.id)?.palette?.mood).toBe("따뜻한");
  });
});

describe("움직이는 GIF", () => {
  it("사진 한 장으로 줌인 GIF를 만들고, 두 장이면 컷 전환 GIF를 만든다", async () => {
    const one = await sample({ r: 210, g: 180, b: 140 }, 400, 500);
    const two = await sample({ r: 60, g: 90, b: 120 }, 400, 500);

    const single = await makeMotionGif([one], { width: 320, frames: 8, delayMs: 90 });
    expect(single.buffer.subarray(0, 6).toString()).toBe("GIF89a");
    expect(single.width).toBe(320);
    expect(single.height).toBe(400);
    expect(single.frames).toBe(8);

    const cuts = await makeMotionGif([one, two], { width: 320, frames: 10, mode: "cuts" });
    expect(cuts.buffer.subarray(0, 6).toString()).toBe("GIF89a");
    expect(cuts.frames).toBe(10);
    expect(cuts.byteLength).toBeGreaterThan(1000);
  }, 60_000);
});

describe("AI 채팅 수정", () => {
  it("자연어 지시로 선택한 섹션 문구만 바꾸고 수치·단위는 그대로 둔다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "채팅 수정 텀블러" });
    const template = getTemplate(project.templateId);
    const blocks = generateDraft({
      project,
      template,
      photos: repos.photos.list(project.id),
      facts: [],
      factCandidates: [],
      brandKit: null,
      approvedName: "채팅 수정 텀블러 500mL",
    }).map((block, index) => ({ ...block, id: `${project.id}-chat-${index}`, projectId: project.id }));
    repos.blocks.replaceAll(project.id, blocks);

    const hook = repos.blocks.list(project.id).find((block) => block.type === "hook")!;
    // 긴 제목을 넣어 "문장 짧게"가 실제로 줄이는지 본다.
    const longTitle = "매일 아침 따뜻한 커피를 오래 즐길 수 있도록 만든 진공 단열 텀블러입니다";
    repos.blocks.update(project.id, hook.id, { data: { ...(hook.data as Record<string, unknown>), title: longTitle } as typeof hook.data });
    const beforeBlock = repos.blocks.get(project.id, hook.id)!;
    const result = await runChatEdit(
      repos,
      project,
      repos.blocks.list(project.id),
      [],
      "문장 짧게",
      hook.id,
    );

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].blockId).toBe(hook.id);
    expect(result.provider).toBe("local_copy_editor");
    const after = repos.blocks.get(project.id, hook.id)!.data as { title: string };
    expect(after.title.length).toBeLessThan(longTitle.length);

    const numbers = (text: string) => text.match(/\d+(?:[.,]\d+)?/g) ?? [];
    const beforeNumbers = numbers(JSON.stringify(beforeBlock.data));
    const afterNumbers = numbers(JSON.stringify(repos.blocks.get(project.id, hook.id)!.data));
    expect(afterNumbers).toEqual(expect.arrayContaining(beforeNumbers));
  });
});
