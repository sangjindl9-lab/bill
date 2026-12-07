import path from "node:path";
import { findChromiumExecutable } from "@/lib/render/chromium";

const dataDir = path.resolve(process.cwd(), "data/test");
// 실행마다 새 DB·저장소를 쓴다(이후 실행에서 멱등키·예약 기록이 섞이지 않게).
const runId = `${process.pid}-${Date.now()}`;

process.env.NDP_DATA_DIR = dataDir;
process.env.NDP_DB_PATH = path.join(dataDir, `unit-${runId}.db`);
process.env.NDP_STORAGE_DIR = path.join(dataDir, `storage-${runId}`);
process.env.NDP_AI_MODE = "disabled";
process.env.NDP_AI_MONTHLY_BUDGET_KRW = "0";
process.env.NDP_MAX_UPLOAD_MB = "15";
// 보안 검증용 가짜 키 — 실제 호출은 하지 않는다(NDP_AI_MODE=disabled).
process.env.ANTHROPIC_API_KEY = "sk-ant-test-SECRET-KEY-1234567890";

const chromium = findChromiumExecutable();
if (chromium) process.env.NDP_CHROMIUM_PATH = chromium;
