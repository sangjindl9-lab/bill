import { defineConfig } from "@playwright/test";
import { findChromiumExecutable } from "./src/lib/render/chromium";

const executablePath = findChromiumExecutable();
const PORT = Number(process.env.NDP_E2E_PORT || 3100);
const baseURL = `http://127.0.0.1:${PORT}`;
// 테스트용 관리자 자격 — 실제 비밀번호는 환경변수로만 주입한다.
const ADMIN_ID = process.env.ADMIN_ID || "admin";
const ADMIN_PW = process.env.ADMIN_PW || "ndp-e2e-admin-pw";
process.env.ADMIN_ID = ADMIN_ID;
process.env.ADMIN_PW = ADMIN_PW;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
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
    reuseExistingServer: true,
    timeout: 300_000,
    env: {
      NDP_DATA_DIR: "./data/e2e",
      NDP_DB_PATH: "./data/e2e/nuguna-detail-page.db",
      NDP_STORAGE_DIR: "./data/e2e/storage",
      PORT: String(PORT),
      NDP_AI_MODE: "disabled",
      NDP_AI_MONTHLY_BUDGET_KRW: "0",
      NDP_WEBHOOK_ALLOW_LOOPBACK: "1",
      ADMIN_ID,
      ADMIN_PW,
    },
  },
});
