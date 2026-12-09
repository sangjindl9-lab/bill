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
  {
    id: "002_phase2_phase3",
    sql: `
      -- 2차: 연출 컷(배경 정리·스튜디오 합성)은 파생본에 표시를 남긴다. 원본은 그대로 둔다.
      ALTER TABLE photo_derivatives ADD COLUMN provider TEXT NOT NULL DEFAULT 'local';
      ALTER TABLE photo_derivatives ADD COLUMN staged INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE photo_derivatives ADD COLUMN label TEXT NOT NULL DEFAULT '';

      -- 2차: 엑셀·CSV 일괄 제작 작업 큐
      CREATE TABLE IF NOT EXISTS batch_jobs (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        name TEXT NOT NULL,
        source_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        mapping TEXT NOT NULL DEFAULT '{}',
        rows_total INTEGER NOT NULL DEFAULT 0,
        rows_done INTEGER NOT NULL DEFAULT 0,
        rows_failed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_batch_jobs_owner ON batch_jobs(owner_key, created_at DESC);

      CREATE TABLE IF NOT EXISTS batch_rows (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES batch_jobs(id) ON DELETE CASCADE,
        row_index INTEGER NOT NULL,
        sku TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        payload TEXT NOT NULL DEFAULT '{}',
        photo_refs TEXT NOT NULL DEFAULT '[]',
        project_id TEXT,
        error TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_batch_rows_job ON batch_rows(job_id, row_index);

      -- 2차: 다국어(ko/en/ja) 버전
      CREATE TABLE IF NOT EXISTS localizations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        locale TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        title TEXT NOT NULL,
        blocks TEXT NOT NULL DEFAULT '[]',
        facts TEXT NOT NULL DEFAULT '[]',
        conversions TEXT NOT NULL DEFAULT '[]',
        provider TEXT NOT NULL DEFAULT 'local_dictionary',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(project_id, locale)
      );

      -- 3차: 팀·권한·검수 이력
      CREATE TABLE IF NOT EXISTS team_members (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'invited',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_team_members_owner ON team_members(owner_key, created_at);

      CREATE TABLE IF NOT EXISTS review_comments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        author TEXT NOT NULL,
        role TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_review_comments_project ON review_comments(project_id, created_at);

      CREATE TABLE IF NOT EXISTS approval_logs (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        owner_key TEXT NOT NULL,
        actor TEXT NOT NULL,
        role TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_approval_logs_project ON approval_logs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        project_id TEXT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT,
        read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_owner ON notifications(owner_key, created_at DESC);

      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        url TEXT NOT NULL,
        events TEXT NOT NULL,
        secret TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_webhooks_owner ON webhooks(owner_key, created_at);

      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id TEXT PRIMARY KEY,
        webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
        event TEXT NOT NULL,
        status TEXT NOT NULL,
        status_code INTEGER,
        signature TEXT,
        payload TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);

      -- 3차: 쇼핑몰 게시 커넥터(로컬 샌드박스 + 공식 API 설정 자리)
      CREATE TABLE IF NOT EXISTS publish_connections (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        channel TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'disconnected',
        api_key_masked TEXT,
        api_key_secret TEXT,
        extra TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_key, channel)
      );

      CREATE TABLE IF NOT EXISTS publish_history (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        owner_key TEXT NOT NULL,
        channel TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'sandbox',
        status TEXT NOT NULL,
        version INTEGER NOT NULL,
        snapshot TEXT NOT NULL,
        message TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_publish_history_project ON publish_history(project_id, created_at DESC);
    `,
  },
  {
    id: "003_ai_generation",
    sql: `
      -- AI 상세페이지 생성: 사진 분석 결과와 단계별 진행 상태를 프로젝트에 남긴다.
      ALTER TABLE projects ADD COLUMN ai_analysis TEXT;
      ALTER TABLE projects ADD COLUMN ai_generation TEXT;

      -- AI 가 만든 착용·연출·디테일 컷은 원본 사진과 구분해 표시한다.
      ALTER TABLE photos ADD COLUMN provider TEXT NOT NULL DEFAULT '';
      ALTER TABLE photos ADD COLUMN source_photo_id TEXT;
      ALTER TABLE photos ADD COLUMN ai_cut_kind TEXT;
    `,
  },
  {
    id: "004_theme",
    sql: `
      -- 레퍼런스 이미지에서 추출한 색상·무드를 프로젝트 전체 색감에 적용한다.
      ALTER TABLE projects ADD COLUMN palette_json TEXT;
    `,
  },
  {
    id: "005_ai_command",
    sql: `
      -- 통합 AI 명령(문구·색상·스타일·배치) 실행 기록과 되돌리기 스냅샷
      CREATE TABLE IF NOT EXISTS ai_command_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        instruction TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT,
        summary TEXT NOT NULL DEFAULT '[]',
        snapshot TEXT NOT NULL,
        undone INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_command_runs_project ON ai_command_runs(project_id, created_at DESC);
    `,
  },
  {
    id: "006_fixed_banners",
    sql: `
      -- 쇼핑몰 공통 고정 배너(이벤트·공지·배송 안내 등) 보관함
      CREATE TABLE IF NOT EXISTS fixed_banners (
        id TEXT PRIMARY KEY,
        owner_key TEXT NOT NULL,
        name TEXT NOT NULL,
        position TEXT NOT NULL DEFAULT 'bottom',
        auto_attach INTEGER NOT NULL DEFAULT 1,
        order_index INTEGER NOT NULL DEFAULT 0,
        mime TEXT NOT NULL,
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fixed_banners_owner ON fixed_banners(owner_key, order_index, created_at);
    `,
  },
  {
    id: "007_users",
    sql: `
      -- 로그인 회원. 비로그인(게스트) 흐름은 그대로 두고, 로그인하면 이 owner_key 로 프로젝트를 묶는다.
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        owner_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at DESC);
    `,
  },
  {
    id: "008_payments",
    sql: `
      -- PG 결제 주문·내역. 키 자체는 settings(pg:config)에 두고 화면에는 마스킹만 보여 준다.
      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL UNIQUE,
        owner_key TEXT NOT NULL,
        user_id TEXT,
        item_kind TEXT NOT NULL,
        item_id TEXT NOT NULL,
        item_name TEXT NOT NULL,
        amount_krw INTEGER NOT NULL,
        provider TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        payment_key TEXT,
        receipt_url TEXT,
        failure_reason TEXT,
        created_at TEXT NOT NULL,
        paid_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_payments_owner ON payments(owner_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status, created_at DESC);
    `,
  },
  {
    id: "009_admin_ops",
    sql: `
      -- 관리자 관제: AI 호출 소요 시간(ms)과 기간별 집계용 인덱스.
      ALTER TABLE ai_runs ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS idx_ai_runs_created ON ai_runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_runs_provider ON ai_runs(provider, model, created_at DESC);

      -- 환불 처리 시각: 기간별 환불액을 결제 시각이 아니라 환불 시각 기준으로도 볼 수 있게 남긴다.
      ALTER TABLE payments ADD COLUMN refunded_at TEXT;
      ALTER TABLE payments ADD COLUMN refund_reason TEXT;
      CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at DESC);
    `,
  },
  {
    id: "010_photo_phash",
    sql: `
      -- 사진 지문(퍼셉추얼 해시). 같은 사진·거의 같은 사진이 페이지에 두 번 들어가지 않게 한다.
      ALTER TABLE photos ADD COLUMN phash TEXT;
    `,
  },
  {
    id: "011_sample_projects",
    sql: `
      -- 샘플 체험 프로젝트는 무료 크레딧(건수)에서 제외한다.
      ALTER TABLE projects ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: "012_usage_counters",
    sql: `
      -- 프로젝트를 지워도 줄지 않는 월별 사용량 누적 카운터.
      -- (owner_key, YYYY-MM, kind) 당 한 행. 삭제로 사용 건수를 되돌리는 우회를 막는다.
      CREATE TABLE IF NOT EXISTS usage_counters (
        owner_key TEXT NOT NULL,
        month TEXT NOT NULL,
        kind TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_counters_pk
        ON usage_counters(owner_key, month, kind);
      CREATE INDEX IF NOT EXISTS idx_usage_counters_month ON usage_counters(month, kind);
    `,
  },
];

/** 문서화용: 삭제·보존 정책은 docs/DATA_RETENTION.md 참고 */
export const RETENTION_NOTES = {
  originals: "프로젝트 삭제 요청 시 원본·파생본·출력물을 함께 삭제한다.",
  outputs: "출력물은 프로젝트가 삭제될 때까지 보관하며, 생성 시점 스냅샷을 함께 저장한다.",
  aiRuns: "AI 실행·예산 기록은 중복 차감 검증을 위해 프로젝트 삭제 시 함께 삭제한다.",
  usageCounters:
    "월별 사용 건수(usage_counters)는 프로젝트를 지워도 남긴다. 삭제를 반복해 무료·유료 건수를 되돌리는 것을 막기 위한 기록이다.",
};
