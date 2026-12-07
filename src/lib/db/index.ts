import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "@/lib/config";
import { MIGRATIONS } from "./migrations";

export type Db = Database.Database;

declare global {
  // 개발 모드에서 HMR 이 일어나도 DB 연결을 다시 만들지 않는다.
  var __ndpDb: Db | undefined;
}

function open(): Db {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = new Database(config.dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  runMigrations(db);
  return db;
}

export function runMigrations(db: Db): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const applied = new Set(
    db.prepare("SELECT id FROM schema_migrations").all().map((row) => (row as { id: string }).id),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    const apply = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)").run(
        migration.id,
        new Date().toISOString(),
      );
    });
    apply();
  }
}

export function getDb(): Db {
  if (!globalThis.__ndpDb) {
    globalThis.__ndpDb = open();
  }
  return globalThis.__ndpDb;
}

export function closeDb(): void {
  globalThis.__ndpDb?.close();
  globalThis.__ndpDb = undefined;
}
