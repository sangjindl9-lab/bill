import { defineConfig } from "@playwright/test";
import { findChromiumExecutable } from "./src/lib/render/chromium";

const executablePath = findChromiumExecutable();
const PORT = Number(process.env.NDP_AI_E2E_PORT || 3102);
const baseURL = `http://127.0.0.1:${PORT}`;

/**
 * AI 생성 흐름 전용 E2E.
 * 외부 유료 호출 없이 고정 응답(NDP_AI_MOCK=1)으로 사진 1장 → 완성 페이지까지 검증한다.
 */
export default defineConfig({
  testDir: "./tests/e2e-ai",
  timeout: 240_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    launchOptions: executablePath
      ? { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] }
      : { args: ["--no-sandbox", "--disable-dev-shm-usage"] },
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: "npm run start",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NDP_DATA_DIR: "./data/e2e-ai",
      NDP_DB_PATH: "./data/e2e-ai/nuguna-detail-page.db",
      NDP_STORAGE_DIR: "./data/e2e-ai/storage",
      PORT: String(PORT),
      NDP_AI_MODE: "enabled",
      NDP_AI_MOCK: "1",
      NDP_AI_MONTHLY_BUDGET_KRW: "50000",
      NDP_IMAGE_PROVIDER: "auto",
      NDP_WEBHOOK_ALLOW_LOOPBACK: "1",
    },
  },
});
