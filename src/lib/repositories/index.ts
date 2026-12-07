import type { Db } from "@/lib/db";
import type {
  AnyBlock,
  BrandKit,
  Fact,
  OutputRecord,
  Photo,
  PhotoDerivative,
  PhotoRole,
  Project,
  ProjectSnapshot,
  ProjectStatus,
  Version,
} from "@/lib/domain/types";

/* ─────────────────────────── 데이터 접근 인터페이스 ───────────────────────────
 * 향후 PostgreSQL / 객체 저장소로 옮길 수 있도록 화면·API 코드는 아래 인터페이스만 쓴다.
 * SQLite 구현은 같은 파일 아래 SqliteRepositories 에 있다.
 */

export interface ProjectRepository {
  create(input: Omit<Project, "createdAt" | "updatedAt">): Project;
  get(id: string): Project | null;
  listByOwner(ownerKey: string): Project[];
  update(
    id: string,
    patch: Partial<
      Pick<Project, "title" | "status" | "channelPresetId" | "brandKitId" | "dismissedIssues">
    > & { approvedAt?: string | null; downloadedAt?: string | null },
  ): void;
  remove(id: string): void;
}

export interface PhotoRepository {
  insert(photo: Photo): void;
  list(projectId: string): Photo[];
  get(projectId: string, id: string): Photo | null;
  updateRole(projectId: string, id: string, role: PhotoRole, roleSource: Photo["roleSource"]): void;
}

export interface DerivativeRepository {
  insert(derivative: PhotoDerivative): void;
  list(projectId: string): PhotoDerivative[];
}

export interface FactRepository {
  insert(fact: Fact): void;
  list(projectId: string): Fact[];
  get(projectId: string, id: string): Fact | null;
  update(
    projectId: string,
    id: string,
    patch: Partial<Pick<Fact, "value" | "unit" | "source" | "evidence" | "status" | "previousValue" | "conflictValue" | "label">>,
  ): void;
  remove(projectId: string, id: string): void;
}

export interface BlockRepository {
  insert(block: AnyBlock): void;
  list(projectId: string): AnyBlock[];
  get(projectId: string, id: string): AnyBlock | null;
  update(
    projectId: string,
    id: string,
    patch: Partial<Pick<AnyBlock, "data" | "style" | "visible" | "orderIndex" | "recheck" | "recheckReason" | "factRefs">>,
  ): void;
  remove(projectId: string, id: string): void;
  replaceAll(projectId: string, blocks: AnyBlock[]): void;
}

export interface VersionRepository {
  insert(version: Version): void;
  list(projectId: string): Version[];
  get(projectId: string, id: string): Version | null;
}

export interface AiRunRepository {
  insert(run: AiRunRecord): void;
  findByKey(idempotencyKey: string): AiRunRecord | null;
  update(id: string, patch: Partial<AiRunRecord>): void;
  listByProject(projectId: string): AiRunRecord[];
}

export interface AiRunRecord {
  id: string;
  projectId: string;
  idempotencyKey: string;
  kind: "draft" | "block_edit";
  provider: string;
  model: string | null;
  status: "pending" | "succeeded" | "failed" | "budget_exceeded" | "unknown_outcome";
  scope: string | null;
  estimatedKrw: number;
  chargedKrw: number;
  result: string | null;
  error: string | null;
  needsReview: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetRepository {
  insert(reservation: BudgetReservation): void;
  sumForMonth(monthPrefix: string): number;
  updateStatus(id: string, status: BudgetReservation["status"], amountKrw?: number): void;
  findByRun(aiRunId: string): BudgetReservation | null;
  listForMonth(monthPrefix: string): BudgetReservation[];
}

export interface BudgetReservation {
  id: string;
  aiRunId: string;
  projectId: string;
  amountKrw: number;
  status: "reserved" | "charged" | "refunded" | "unknown";
  createdAt: string;
  updatedAt: string;
}

export interface OutputRepository {
  insert(output: OutputRecord): void;
  list(projectId: string): OutputRecord[];
  get(id: string): OutputRecord | null;
  countFor(projectId: string): number;
}

export interface BrandKitRepository {
  create(kit: BrandKit): void;
  get(id: string): BrandKit | null;
  listByOwner(ownerKey: string): BrandKit[];
  update(id: string, patch: Partial<BrandKit>): void;
}

export interface SettingsRepository {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Repositories {
  projects: ProjectRepository;
  photos: PhotoRepository;
  derivatives: DerivativeRepository;
  facts: FactRepository;
  blocks: BlockRepository;
  versions: VersionRepository;
  aiRuns: AiRunRepository;
  budget: BudgetRepository;
  outputs: OutputRepository;
  brandKits: BrandKitRepository;
  settings: SettingsRepository;
  /** 여러 저장소 쓰기를 한 트랜잭션으로 묶는다 (예산 예약·중복 방지). */
  transaction<T>(fn: () => T): T;
}

/* ─────────────────────────── SQLite 구현 ─────────────────────────── */

type Row = Record<string, unknown>;

const now = () => new Date().toISOString();

export class SqliteRepositories implements Repositories {
  constructor(private readonly db: Db) {}

  projects: ProjectRepository = {
    create: (input) => {
      const timestamp = now();
      this.db
        .prepare(
          `INSERT INTO projects (id, owner_key, title, status, template_id, channel_preset_id, brand_kit_id, dismissed_issues, created_at, updated_at, approved_at, downloaded_at)
           VALUES (@id, @ownerKey, @title, @status, @templateId, @channelPresetId, @brandKitId, @dismissedIssues, @createdAt, @updatedAt, @approvedAt, @downloadedAt)`,
        )
        .run({
          ...input,
          dismissedIssues: JSON.stringify(input.dismissedIssues ?? []),
          createdAt: timestamp,
          updatedAt: timestamp,
          approvedAt: input.approvedAt ?? null,
          downloadedAt: input.downloadedAt ?? null,
        });
      return { ...input, createdAt: timestamp, updatedAt: timestamp };
    },
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as Row | undefined;
      return row ? mapProject(row) : null;
    },
    listByOwner: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM projects WHERE owner_key = ? ORDER BY updated_at DESC")
        .all(ownerKey) as Row[]).map(mapProject),
    update: (id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      const map: Record<string, string> = {
        title: "title",
        status: "status",
        channelPresetId: "channel_preset_id",
        brandKitId: "brand_kit_id",
        dismissedIssues: "dismissed_issues",
        approvedAt: "approved_at",
        downloadedAt: "downloaded_at",
      };
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(key === "dismissedIssues" ? JSON.stringify(value ?? []) : value);
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE projects SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
    remove: (id) => {
      this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    },
  };

  photos: PhotoRepository = {
    insert: (photo) => {
      this.db
        .prepare(
          `INSERT INTO photos (id, project_id, original_name, mime, width, height, bytes, role, role_source, warnings, order_index, created_at)
           VALUES (@id, @projectId, @originalName, @mime, @width, @height, @bytes, @role, @roleSource, @warnings, @orderIndex, @createdAt)`,
        )
        .run({ ...photo, warnings: JSON.stringify(photo.warnings) });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM photos WHERE project_id = ? ORDER BY order_index")
        .all(projectId) as Row[]).map(mapPhoto),
    get: (projectId, id) => {
      const row = this.db
        .prepare("SELECT * FROM photos WHERE project_id = ? AND id = ?")
        .get(projectId, id) as Row | undefined;
      return row ? mapPhoto(row) : null;
    },
    updateRole: (projectId, id, role, roleSource) => {
      this.db
        .prepare("UPDATE photos SET role = ?, role_source = ? WHERE project_id = ? AND id = ?")
        .run(role, roleSource, projectId, id);
    },
  };

  derivatives: DerivativeRepository = {
    insert: (derivative) => {
      this.db
        .prepare(
          `INSERT INTO photo_derivatives (id, project_id, photo_id, kind, params, width, height, created_at)
           VALUES (@id, @projectId, @photoId, @kind, @params, @width, @height, @createdAt)`,
        )
        .run({ ...derivative, params: JSON.stringify(derivative.params) });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM photo_derivatives WHERE project_id = ? ORDER BY created_at")
        .all(projectId) as Row[]).map(mapDerivative),
  };

  facts: FactRepository = {
    insert: (fact) => {
      this.db
        .prepare(
          `INSERT INTO facts (id, project_id, kind, label, value, unit, source, evidence, status, previous_value, conflict_value, updated_at, created_at)
           VALUES (@id, @projectId, @kind, @label, @value, @unit, @source, @evidence, @status, @previousValue, @conflictValue, @updatedAt, @createdAt)`,
        )
        .run(fact);
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM facts WHERE project_id = ? ORDER BY created_at")
        .all(projectId) as Row[]).map(mapFact),
    get: (projectId, id) => {
      const row = this.db
        .prepare("SELECT * FROM facts WHERE project_id = ? AND id = ?")
        .get(projectId, id) as Row | undefined;
      return row ? mapFact(row) : null;
    },
    update: (projectId, id, patch) => {
      const map: Record<string, string> = {
        value: "value",
        unit: "unit",
        source: "source",
        evidence: "evidence",
        status: "status",
        previousValue: "previous_value",
        conflictValue: "conflict_value",
        label: "label",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        values.push((patch as Record<string, unknown>)[key]);
      }
      fields.push("updated_at = ?");
      values.push(now(), projectId, id);
      this.db
        .prepare(`UPDATE facts SET ${fields.join(", ")} WHERE project_id = ? AND id = ?`)
        .run(...values);
    },
    remove: (projectId, id) => {
      this.db.prepare("DELETE FROM facts WHERE project_id = ? AND id = ?").run(projectId, id);
    },
  };

  blocks: BlockRepository = {
    insert: (block) => {
      this.db
        .prepare(
          `INSERT INTO blocks (id, project_id, type, order_index, visible, data, style, fact_refs, recheck, recheck_reason, updated_at)
           VALUES (@id, @projectId, @type, @orderIndex, @visible, @data, @style, @factRefs, @recheck, @recheckReason, @updatedAt)`,
        )
        .run({
          ...block,
          visible: block.visible ? 1 : 0,
          data: JSON.stringify(block.data),
          style: JSON.stringify(block.style),
          factRefs: JSON.stringify(block.factRefs),
          recheck: block.recheck ? 1 : 0,
        });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM blocks WHERE project_id = ? ORDER BY order_index")
        .all(projectId) as Row[]).map(mapBlock),
    get: (projectId, id) => {
      const row = this.db
        .prepare("SELECT * FROM blocks WHERE project_id = ? AND id = ?")
        .get(projectId, id) as Row | undefined;
      return row ? mapBlock(row) : null;
    },
    update: (projectId, id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      if ("data" in patch) {
        fields.push("data = ?");
        values.push(JSON.stringify(patch.data));
      }
      if ("style" in patch) {
        fields.push("style = ?");
        values.push(JSON.stringify(patch.style));
      }
      if ("visible" in patch) {
        fields.push("visible = ?");
        values.push(patch.visible ? 1 : 0);
      }
      if ("orderIndex" in patch) {
        fields.push("order_index = ?");
        values.push(patch.orderIndex);
      }
      if ("factRefs" in patch) {
        fields.push("fact_refs = ?");
        values.push(JSON.stringify(patch.factRefs));
      }
      if ("recheck" in patch) {
        fields.push("recheck = ?");
        values.push(patch.recheck ? 1 : 0);
      }
      if ("recheckReason" in patch) {
        fields.push("recheck_reason = ?");
        values.push(patch.recheckReason);
      }
      fields.push("updated_at = ?");
      values.push(now(), projectId, id);
      this.db.prepare(`UPDATE blocks SET ${fields.join(", ")} WHERE project_id = ? AND id = ?`).run(...values);
    },
    remove: (projectId, id) => {
      this.db.prepare("DELETE FROM blocks WHERE project_id = ? AND id = ?").run(projectId, id);
    },
    replaceAll: (projectId, blocks) => {
      const run = this.db.transaction(() => {
        this.db.prepare("DELETE FROM blocks WHERE project_id = ?").run(projectId);
        for (const block of blocks) {
          this.blocks.insert({ ...block, projectId });
        }
      });
      run();
    },
  };

  versions: VersionRepository = {
    insert: (version) => {
      this.db
        .prepare(
          "INSERT INTO versions (id, project_id, name, snapshot, created_at) VALUES (@id, @projectId, @name, @snapshot, @createdAt)",
        )
        .run({ ...version, snapshot: JSON.stringify(version.snapshot) });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM versions WHERE project_id = ? ORDER BY created_at DESC")
        .all(projectId) as Row[]).map(mapVersion),
    get: (projectId, id) => {
      const row = this.db
        .prepare("SELECT * FROM versions WHERE project_id = ? AND id = ?")
        .get(projectId, id) as Row | undefined;
      return row ? mapVersion(row) : null;
    },
  };

  aiRuns: AiRunRepository = {
    insert: (run) => {
      this.db
        .prepare(
          `INSERT INTO ai_runs (id, project_id, idempotency_key, kind, provider, model, status, scope, estimated_krw, charged_krw, result, error, needs_review, created_at, updated_at)
           VALUES (@id, @projectId, @idempotencyKey, @kind, @provider, @model, @status, @scope, @estimatedKrw, @chargedKrw, @result, @error, @needsReview, @createdAt, @updatedAt)`,
        )
        .run({ ...run, needsReview: run.needsReview ? 1 : 0 });
    },
    findByKey: (idempotencyKey) => {
      const row = this.db
        .prepare("SELECT * FROM ai_runs WHERE idempotency_key = ?")
        .get(idempotencyKey) as Row | undefined;
      return row ? mapAiRun(row) : null;
    },
    update: (id, patch) => {
      const map: Record<string, string> = {
        status: "status",
        chargedKrw: "charged_krw",
        result: "result",
        error: "error",
        needsReview: "needs_review",
        model: "model",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(key === "needsReview" ? (value ? 1 : 0) : value);
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE ai_runs SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
    listByProject: (projectId) =>
      (this.db
        .prepare("SELECT * FROM ai_runs WHERE project_id = ? ORDER BY created_at DESC")
        .all(projectId) as Row[]).map(mapAiRun),
  };

  budget: BudgetRepository = {
    insert: (reservation) => {
      this.db
        .prepare(
          `INSERT INTO budget_reservations (id, ai_run_id, project_id, amount_krw, status, created_at, updated_at)
           VALUES (@id, @aiRunId, @projectId, @amountKrw, @status, @createdAt, @updatedAt)`,
        )
        .run(reservation);
    },
    sumForMonth: (monthPrefix) => {
      const row = this.db
        .prepare(
          `SELECT COALESCE(SUM(amount_krw), 0) AS total FROM budget_reservations
           WHERE status IN ('reserved','charged','unknown') AND created_at LIKE ?`,
        )
        .get(`${monthPrefix}%`) as { total: number };
      return row.total;
    },
    updateStatus: (id, status, amountKrw) => {
      if (typeof amountKrw === "number") {
        this.db
          .prepare("UPDATE budget_reservations SET status = ?, amount_krw = ?, updated_at = ? WHERE id = ?")
          .run(status, amountKrw, now(), id);
        return;
      }
      this.db
        .prepare("UPDATE budget_reservations SET status = ?, updated_at = ? WHERE id = ?")
        .run(status, now(), id);
    },
    findByRun: (aiRunId) => {
      const row = this.db
        .prepare("SELECT * FROM budget_reservations WHERE ai_run_id = ? ORDER BY created_at DESC LIMIT 1")
        .get(aiRunId) as Row | undefined;
      return row ? mapReservation(row) : null;
    },
    listForMonth: (monthPrefix) =>
      (this.db
        .prepare("SELECT * FROM budget_reservations WHERE created_at LIKE ? ORDER BY created_at DESC")
        .all(`${monthPrefix}%`) as Row[]).map(mapReservation),
  };

  outputs: OutputRepository = {
    insert: (output) => {
      this.db
        .prepare(
          `INSERT INTO outputs (id, project_id, kind, filename, path, bytes, project_version, template_version, channel_preset_id, channel_version, snapshot, created_at)
           VALUES (@id, @projectId, @kind, @filename, @path, @bytes, @projectVersion, @templateVersion, @channelPresetId, @channelVersion, @snapshot, @createdAt)`,
        )
        .run({ ...output, snapshot: JSON.stringify(output.snapshot) });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM outputs WHERE project_id = ? ORDER BY created_at DESC")
        .all(projectId) as Row[]).map(mapOutput),
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM outputs WHERE id = ?").get(id) as Row | undefined;
      return row ? mapOutput(row) : null;
    },
    countFor: (projectId) => {
      const row = this.db
        .prepare("SELECT COUNT(*) AS count FROM outputs WHERE project_id = ?")
        .get(projectId) as { count: number };
      return row.count;
    },
  };

  brandKits: BrandKitRepository = {
    create: (kit) => {
      this.db
        .prepare(
          `INSERT INTO brand_kits (id, owner_key, name, logo_asset_id, colors, font_family, tone, banned_words, common_notices, created_at, updated_at)
           VALUES (@id, @ownerKey, @name, @logoAssetId, @colors, @fontFamily, @tone, @bannedWords, @commonNotices, @createdAt, @updatedAt)`,
        )
        .run({
          ...kit,
          colors: JSON.stringify(kit.colors),
          bannedWords: JSON.stringify(kit.bannedWords),
        });
    },
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM brand_kits WHERE id = ?").get(id) as Row | undefined;
      return row ? mapBrandKit(row) : null;
    },
    listByOwner: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM brand_kits WHERE owner_key = ? ORDER BY updated_at DESC")
        .all(ownerKey) as Row[]).map(mapBrandKit),
    update: (id, patch) => {
      const map: Record<string, string> = {
        name: "name",
        logoAssetId: "logo_asset_id",
        colors: "colors",
        fontFamily: "font_family",
        tone: "tone",
        bannedWords: "banned_words",
        commonNotices: "common_notices",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(
          key === "colors" || key === "bannedWords" ? JSON.stringify(value ?? (key === "colors" ? {} : [])) : value,
        );
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE brand_kits SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
  };

  transaction = <T,>(fn: () => T): T => this.db.transaction(fn)();

  settings: SettingsRepository = {
    get: (key) => {
      const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
        | { value: string }
        | undefined;
      return row?.value ?? null;
    },
    set: (key, value) => {
      this.db
        .prepare(
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        )
        .run(key, value, now());
    },
  };
}

/* ─────────────────────────── row → 도메인 ─────────────────────────── */

function mapProject(row: Row): Project {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    title: String(row.title),
    status: row.status as ProjectStatus,
    templateId: String(row.template_id),
    channelPresetId: String(row.channel_preset_id),
    brandKitId: (row.brand_kit_id as string | null) ?? null,
    dismissedIssues: JSON.parse(String(row.dismissed_issues ?? "[]")) as string[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    approvedAt: (row.approved_at as string | null) ?? null,
    downloadedAt: (row.downloaded_at as string | null) ?? null,
  };
}

function mapPhoto(row: Row): Photo {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    originalName: String(row.original_name),
    mime: String(row.mime),
    width: Number(row.width),
    height: Number(row.height),
    bytes: Number(row.bytes),
    role: row.role as Photo["role"],
    roleSource: row.role_source as Photo["roleSource"],
    warnings: JSON.parse(String(row.warnings ?? "[]")) as Photo["warnings"],
    orderIndex: Number(row.order_index),
    createdAt: String(row.created_at),
  };
}

function mapDerivative(row: Row): PhotoDerivative {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    photoId: String(row.photo_id),
    kind: row.kind as PhotoDerivative["kind"],
    params: JSON.parse(String(row.params ?? "{}")) as Record<string, number | string>,
    width: Number(row.width),
    height: Number(row.height),
    createdAt: String(row.created_at),
  };
}

function mapFact(row: Row): Fact {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    kind: row.kind as Fact["kind"],
    label: String(row.label),
    value: String(row.value),
    unit: (row.unit as string | null) ?? null,
    source: row.source as Fact["source"],
    evidence: (row.evidence as string | null) ?? null,
    status: row.status as Fact["status"],
    previousValue: (row.previous_value as string | null) ?? null,
    conflictValue: (row.conflict_value as string | null) ?? null,
    updatedAt: String(row.updated_at),
    createdAt: String(row.created_at),
  };
}

function mapBlock(row: Row): AnyBlock {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    type: row.type as AnyBlock["type"],
    orderIndex: Number(row.order_index),
    visible: Number(row.visible) === 1,
    data: JSON.parse(String(row.data)) as AnyBlock["data"],
    style: JSON.parse(String(row.style)) as AnyBlock["style"],
    factRefs: JSON.parse(String(row.fact_refs ?? "[]")) as string[],
    recheck: Number(row.recheck) === 1,
    recheckReason: (row.recheck_reason as string | null) ?? null,
    updatedAt: String(row.updated_at),
  } as AnyBlock;
}

function mapVersion(row: Row): Version {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    name: String(row.name),
    snapshot: JSON.parse(String(row.snapshot)) as ProjectSnapshot,
    createdAt: String(row.created_at),
  };
}

function mapAiRun(row: Row): AiRunRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    idempotencyKey: String(row.idempotency_key),
    kind: row.kind as AiRunRecord["kind"],
    provider: String(row.provider),
    model: (row.model as string | null) ?? null,
    status: row.status as AiRunRecord["status"],
    scope: (row.scope as string | null) ?? null,
    estimatedKrw: Number(row.estimated_krw),
    chargedKrw: Number(row.charged_krw),
    result: (row.result as string | null) ?? null,
    error: (row.error as string | null) ?? null,
    needsReview: Number(row.needs_review) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapReservation(row: Row): BudgetReservation {
  return {
    id: String(row.id),
    aiRunId: String(row.ai_run_id),
    projectId: String(row.project_id),
    amountKrw: Number(row.amount_krw),
    status: row.status as BudgetReservation["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapOutput(row: Row): OutputRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    kind: row.kind as OutputRecord["kind"],
    filename: String(row.filename),
    path: String(row.path),
    bytes: Number(row.bytes),
    projectVersion: Number(row.project_version),
    templateVersion: String(row.template_version),
    channelPresetId: String(row.channel_preset_id),
    channelVersion: String(row.channel_version),
    snapshot: JSON.parse(String(row.snapshot)) as ProjectSnapshot,
    createdAt: String(row.created_at),
  };
}

function mapBrandKit(row: Row): BrandKit {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    name: String(row.name),
    logoAssetId: (row.logo_asset_id as string | null) ?? null,
    colors: JSON.parse(String(row.colors)) as BrandKit["colors"],
    fontFamily: String(row.font_family),
    tone: String(row.tone),
    bannedWords: JSON.parse(String(row.banned_words ?? "[]")) as string[],
    commonNotices: String(row.common_notices),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createRepositories(db: Db): Repositories {
  return new SqliteRepositories(db);
}
