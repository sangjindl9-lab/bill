import { describe, expect, it } from "vitest";
import { renderDetailPageHtml, escapeHtml } from "@/lib/render/html";
import { getTemplate } from "@/lib/domain/templates";
import { getChannelPreset } from "@/lib/domain/channel-presets";
import type { AnyBlock } from "@/lib/domain/types";
import { createBlock } from "@/lib/domain/blocks";
import { makeProject } from "./helpers";

describe("상세페이지 렌더러", () => {
  it("제품명과 '누구나 상세 페이지'가 제목에 들어간다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "렌더 테스트" });
    const template = getTemplate(project.templateId);
    const block = createBlock("hero", template, 0);
    const html = renderDetailPageHtml({
      productTitle: "렌더 테스트",
      template,
      channel: getChannelPreset(project.channelPresetId),
      blocks: [{ ...block, id: "b1" } as AnyBlock],
      photos: repos.photos.list(project.id),
      facts: [],
      brandKit: null,
      imageSrc: () => null,
      watermark: true,
    });
    expect(html).toContain("<title>렌더 테스트 상세페이지 | 누구나 상세 페이지</title>");
    expect(html).toContain("초안");
  });

  it("상세페이지 끝에 신뢰 푸터·제작사 안내를 넣지 않는다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "푸터 제거 확인" });
    const template = getTemplate(project.templateId);
    const faq = { ...createBlock("faq", template, 0), id: "b-faq" } as AnyBlock;
    const html = renderDetailPageHtml({
      productTitle: "푸터 제거 확인",
      template,
      channel: getChannelPreset(project.channelPresetId),
      blocks: [faq],
      photos: repos.photos.list(project.id),
      facts: [],
      brandKit: null,
      imageSrc: () => null,
      watermark: false,
    });
    expect(html).not.toContain("ndp-footer");
    expect(html).not.toContain("안전 결제");
    expect(html).not.toContain("누구나 상세 페이지로 제작");
    expect(html).not.toContain("AI로 생성한 이미지");
  });

  it("편집 모드 미리보기에는 클릭해서 수정하는 연결이 들어간다", async () => {
    const { project, repos } = await makeProject({ photos: 1, title: "편집 모드" });
    const template = getTemplate(project.templateId);
    const hero = { ...createBlock("hero", template, 0), id: "b-hero" } as AnyBlock;
    const html = renderDetailPageHtml({
      productTitle: "편집 모드",
      template,
      channel: getChannelPreset(project.channelPresetId),
      blocks: [hero],
      photos: repos.photos.list(project.id),
      facts: [],
      brandKit: null,
      imageSrc: () => null,
      watermark: true,
      editorMode: true,
    });
    expect(html).toContain("ndp-editor");
    expect(html).toContain('data-ndp-field="heading"');
    expect(html).toContain("select-block");
  });

  it("HTML 을 이스케이프해 스크립트를 실행하지 않는다", () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });

  it("블록 텍스트를 HTML 로 주입해도 태그가 살아나지 않는다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    const template = getTemplate(project.templateId);
    const block = createBlock("points", template, 0);
    const injected = {
      ...block,
      id: "b-points",
      data: { title: "포인트", items: [{ title: "<img src=x onerror=alert(1)>", body: "본문" }] },
    } as AnyBlock;
    const html = renderDetailPageHtml({
      productTitle: "테스트",
      template,
      channel: getChannelPreset(project.channelPresetId),
      blocks: [injected],
      photos: repos.photos.list(project.id),
      facts: [],
      brandKit: null,
      imageSrc: () => null,
      watermark: false,
    });
    expect(html).not.toContain("<img src=x onerror");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
