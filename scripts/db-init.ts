import fs from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";
import { getDb, closeDb } from "@/lib/db";

const db = getDb();
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  .all()
  .map((row) => (row as { name: string }).name);

fs.mkdirSync(config.storageDir, { recursive: true });

console.log("DB 준비 완료");
console.log(`- DB 파일: ${config.dbPath}`);
console.log(`- 저장소: ${config.storageDir}`);
console.log(`- 테이블: ${tables.join(", ")}`);
closeDb();
