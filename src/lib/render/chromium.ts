import fs from "node:fs";
import path from "node:path";

/**
 * 출력물 렌더링에 사용할 Chromium 실행 파일을 찾는다.
 * - NDP_CHROMIUM_PATH 로 직접 지정할 수 있다.
 * - Playwright 캐시(~/.cache/ms-playwright)에 설치된 headless shell 을 자동 탐색한다.
 * - 설치된 Playwright 브라우저가 없으면 null 을 돌려주고, 호출 쪽에서 안내 메시지를 낸다.
 */
export function findChromiumExecutable(): string | null {
  const direct = process.env.NDP_CHROMIUM_PATH?.trim();
  if (direct && fs.existsSync(direct)) return direct;

  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.HOME ? path.join(process.env.HOME, ".cache", "ms-playwright") : null,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "ms-playwright")
      : null,
    process.env.HOME ? path.join(process.env.HOME, "Library", "Caches", "ms-playwright") : null,
  ].filter((value): value is string => Boolean(value));

  const candidates: string[] = [];
  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    // headless shell 우선, 그 다음 전체 chromium
    for (const entry of entries.filter((name) => name.startsWith("chromium_headless_shell-"))) {
      candidates.push(path.join(root, entry, "chrome-linux", "headless_shell"));
    }
    for (const entry of entries.filter((name) => name.startsWith("chromium-"))) {
      candidates.push(path.join(root, entry, "chrome-linux", "chrome"));
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function chromiumLaunchEnvNote(): string {
  return "Chromium 실행 파일을 찾지 못했습니다. `npx playwright install chromium` 을 실행하거나 NDP_CHROMIUM_PATH 를 지정해 주세요.";
}
