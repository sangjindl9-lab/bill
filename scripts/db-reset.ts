import fs from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";

/**
 * 로컬 DB·저장소를 비운다. 실수 방지를 위해 --yes 플래그가 필요하다.
 *   npm run db:reset -- --yes
 */
if (!process.argv.includes("--yes")) {
  console.error("로컬 DB와 저장소를 모두 지웁니다. 실행하려면 --yes 를 붙여 주세요.");
  process.exit(1);
}

for (const target of [config.dbPath, `${config.dbPath}-wal`, `${config.dbPath}-shm`]) {
  fs.rmSync(target, { force: true });
  console.log(`삭제: ${path.relative(process.cwd(), target)}`);
}
fs.rmSync(config.storageDir, { recursive: true, force: true });
console.log(`삭제: ${path.relative(process.cwd(), config.storageDir)}`);

const { getDb } = await import("@/lib/db");
getDb();
console.log("빈 DB 로 다시 초기화했습니다.");
