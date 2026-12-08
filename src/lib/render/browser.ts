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
    try {
      const buffer = await page.screenshot({
        fullPage: true,
        type: "png",
        timeout: 120_000,
        animations: "disabled",
      });
      return Buffer.from(buffer);
    } catch {
      // 일부 Chromium 빌드는 아주 긴 페이지의 fullPage 캡처에 실패한다.
      // 이때는 화면을 나눠 찍어 이어 붙인다(같은 결과).
      return captureByScroll(page, width);
    }
  });
}

async function captureByScroll(page: import("playwright-core").Page, width: number): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const viewport = page.viewportSize() ?? { width, height: 1200 };
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.max(400, viewport.height);
  const slices: { top: number; buffer: Buffer }[] = [];
  for (let top = 0; top < total; top += step) {
    const y = Math.min(top, Math.max(0, total - step));
    await page.evaluate((value) => window.scrollTo(0, value), y);
    await page.waitForTimeout(120);
    const buffer = await page.screenshot({ type: "png", timeout: 120_000 });
    slices.push({ top: y, buffer: Buffer.from(buffer) });
    if (y + step >= total) break;
  }
  if (slices.length === 0) throw new Error("페이지를 캡처하지 못했습니다.");
  const composites = slices.map((slice) => ({ input: slice.buffer, top: slice.top, left: 0 }));
  return sharp({ create: { width: viewport.width, height: total, channels: 3, background: "#ffffff" } })
    .composite(composites)
    .png()
    .toBuffer();
}

/** 각 블록의 실제 렌더링 높이(px)를 잰다. 페이지 분할은 이 값으로만 결정한다. */
export async function measureBlocks(html: string, width: number): Promise<BlockHeight[]> {
  return withPage(html, width, async (page) => {
    await page.waitForTimeout(80);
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
