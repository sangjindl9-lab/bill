import { chromium, type Browser } from "playwright-core";
import { findChromiumExecutable, chromiumLaunchEnvNote } from "./chromium";
import type { BlockHeight } from "./paginate";

declare global {
  var __ndpBrowser: Promise<Browser> | undefined;
}

async function getBrowser(): Promise<Browser> {
  if (!globalThis.__ndpBrowser) {
    const executablePath = findChromiumExecutable();
    if (!executablePath) throw new Error(chromiumLaunchEnvNote());
    globalThis.__ndpBrowser = chromium.launch({
      executablePath,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--force-color-profile=srgb"],
    });
  }
  const browser = await globalThis.__ndpBrowser;
  if (!browser.isConnected()) {
    globalThis.__ndpBrowser = undefined;
    return getBrowser();
  }
  return browser;
}

export async function closeBrowser(): Promise<void> {
  const current = globalThis.__ndpBrowser;
  globalThis.__ndpBrowser = undefined;
  if (current) {
    const browser = await current;
    await browser.close().catch(() => undefined);
  }
}

async function withPage<T>(
  html: string,
  width: number,
  fn: (page: import("playwright-core").Page) => Promise<T>,
): Promise<T> {
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width, height: 1200 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => {
      await Promise.all(
        Array.from(document.images).map((image) =>
          image.decode().catch(() => undefined),
        ),
      );
    });
    return await fn(page);
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** 페이지 전체를 세로로 길게 캡처한다. */
export async function renderFullPagePng(html: string, width: number): Promise<Buffer> {
  return withPage(html, width, async (page) => {
    const buffer = await page.screenshot({ fullPage: true, type: "png" });
    return Buffer.from(buffer);
  });
}

/** 각 블록의 실제 렌더링 높이(px)를 잰다. 페이지 분할은 이 값으로만 결정한다. */
export async function measureBlocks(html: string, width: number): Promise<BlockHeight[]> {
  return withPage(html, width, async (page) => {
    const result = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-block-id]"));
      return nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        const overflowing = Array.from(node.querySelectorAll<HTMLElement>("*")) .some(
          (child) => child.scrollWidth > child.clientWidth + 2 && child.clientWidth > 0,
        );
        return {
          blockId: node.dataset.blockId ?? "",
          type: node.dataset.blockType ?? "",
          height: Math.ceil(rect.height),
          overflow: overflowing,
        };
      });
    });
    return result.filter((item) => item.blockId);
  });
}

/** 선택한 블록만 각각 이미지로 캡처한다. (섹션 이미지 출력) */
export async function renderBlocksPng(
  html: string,
  width: number,
  blockIds: string[],
): Promise<Map<string, Buffer>> {
  return withPage(html, width, async (page) => {
    const out = new Map<string, Buffer>();
    for (const blockId of blockIds) {
      const locator = page.locator(`[data-block-id="${blockId}"]`);
      if ((await locator.count()) === 0) continue;
      const buffer = await locator.first().screenshot({ type: "png" });
      out.set(blockId, Buffer.from(buffer));
    }
    return out;
  });
}
