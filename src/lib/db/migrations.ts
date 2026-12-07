export interface Migration {
  id: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: "001_init",
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        template_id TEXT NOT NULL,
        channel_preset_id TEXT NOT NULL DEFAULT 'naver_smartstore',
        brand_kit_id TEXT,
        dismissed_issues TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        approved_at TEXT,
        downloaded_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_key, updated_at DESC);

      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        original_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        bytes INTEGER NOT NULL,
        role TEXT NOT NULL,
        role_source TEXT NOT NULL DEFAULT 'suggested',
        warnings TEXT NOT NULL DEFAULT '[]',
        order_index INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_photos_project ON photos(project_id, order_index);

      CREATE TABLE IF NOT EXISTS photo_derivatives (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        params TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_derivatives_photo ON photo_derivatives(photo_id, created_at);

      CREATE TABLE IF NOT EXISTS facts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        value TEXT NOT NULL,
        unit TEXT,
        source TEXT NOT NULL,
        evidence TEXT,
        status TEXT NOT NULL DEFAULT 'unverified',
        previous_value TEXT,
        conflict_value TEXT,
        updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_facts_project ON facts(project_id, kind);

      CREATE TABLE IF NOT EXISTS blocks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        order_index INTEGER NOT NULL,
        visible INTEGER NOT NULL DEFAULT 1,
        data TEXT NOT NULL,
        style TEXT NOT NULL,
        fact_refs TEXT NOT NULL DEFAULT '[]',
        recheck INTEGER NOT NULL DEFAULT 0,
        recheck_reason TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_blocks_project ON blocks(project_id, order_index);

      CREATE TABLE IF NOT EXISTS versions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        snapshot TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        idempotency_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT,
        status TEXT NOT NULL,
        scope TEXT,
        estimated_krw INTEGER NOT NULL DEFAULT 0,
        charged_krw INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        error TEXT,
        needs_review INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_runs_project ON ai_runs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS budget_reservations (
        id TEXT PRIMARY KEY,
        ai_run_id TEXT NOT NULL REFERENCES ai_runs(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL,
        amount_krw INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outputs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        filename TEXT NOT NULL,
        path TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        project_version INTEGER NOT NULL,
        template_version TEXT NOT NULL,
        channel_preset_id TEXT NOT NULL,
        channel_version TEXT NOT NULL,
        snapshot TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_outputs_project ON outputs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS brand_kits (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        name TEXT NOT NULL,
        logo_asset_id TEXT,
        colors TEXT NOT NULL,
        font_family TEXT NOT NULL,
        tone TEXT NOT NULL,
        banned_words TEXT NOT NULL,
        common_notices TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_brand_kits_owner ON brand_kits(owner_key, updated_at DESC);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
];

/** 문서화용: 삭제·보존 정책은 docs/DATA_RETENTION.md 참고 */
export const RETENTION_NOTES = {
  originals: "프로젝트 삭제 요청 시 원본·파생본·출력물을 함께 삭제한다.",
  outputs: "출력물은 프로젝트가 삭제될 때까지 보관하며, 생성 시점 스냅샷을 함께 저장한다.",
  aiRuns: "AI 실행·예산 기록은 중복 차감 검증을 위해 프로젝트 삭제 시 함께 삭제한다.",
};
