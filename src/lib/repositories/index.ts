import type { Db } from "@/lib/db";
import type {
  AnyBlock,
  BrandKit,
  Fact,
  OutputRecord,
  Photo,
  PhotoDerivative,
  PhotoRole,
  PaletteOverride,
  Project,
  ProjectSnapshot,
  ProjectStatus,
  Version,
} from "@/lib/domain/types";
import type { BannerPosition, FixedBanner } from "@/lib/domain/banners";
import type { User, UserStatus } from "@/lib/domain/users";
import type { Payment, PaymentStatus } from "@/lib/domain/payments";
import type {
  ApprovalLog,
  BatchJob,
  BatchRow,
  Localization,
  Notification,
  PublishConnection,
  PublishHistory,
  ReviewComment,
  TeamMember,
  Webhook,
  WebhookDelivery,
  WebhookEvent,
} from "@/lib/domain/phase23";

/* ─────────────────────────── 데이터 접근 인터페이스 ───────────────────────────
 * 향후 PostgreSQL / 객체 저장소로 옮길 수 있도록 화면·API 코드는 아래 인터페이스만 쓴다.
 * SQLite 구현은 같은 파일 아래 SqliteRepositories 에 있다.
 */

export interface ProjectRepository {
  create(input: Omit<Project, "createdAt" | "updatedAt">): Project;
  get(id: string): Project | null;
  listByOwner(ownerKey: string): Project[];
  reassignOwner(fromOwnerKey: string, toOwnerKey: string): number;
  update(
    id: string,
    patch: Partial<
      Pick<
        Project,
        "title" | "status" | "templateId" | "channelPresetId" | "brandKitId" | "dismissedIssues" | "aiAnalysis" | "aiGeneration" | "palette"
      >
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

export interface AiCommandSnapshot {
  palette: PaletteOverride | null;
  blocks: AnyBlock[];
  /** 템플릿 전체 교체 명령이었으면 되돌릴 때 함께 복구한다 */
  templateId?: string | null;
}

export interface AiCommandRun {
  id: string;
  projectId: string;
  instruction: string;
  provider: string;
  model: string | null;
  /** 변경 요약(JSON 문자열) */
  summary: string;
  snapshot: AiCommandSnapshot;
  undone: boolean;
  createdAt: string;
}

export interface AiCommandRepository {
  insert(run: AiCommandRun): void;
  list(projectId: string, limit?: number): AiCommandRun[];
  get(projectId: string, id: string): AiCommandRun | null;
  markUndone(projectId: string, id: string): void;
  latestUndoable(projectId: string): AiCommandRun | null;
}

export interface AiRunRepository {
  insert(run: AiRunRecord): void;
  findByKey(idempotencyKey: string): AiRunRecord | null;
  update(id: string, patch: Partial<AiRunRecord>): void;
  listByProject(projectId: string): AiRunRecord[];
  countAll(): number;
  sumChargedSince(fromIso: string): number;
  countSince(fromIso: string): number;
  /** 기간별 · 공급자/모델별 집계 (관리자 API 사용량 화면) */
  dailySeries(fromIso: string): AiRunDailyStat[];
  breakdownSince(fromIso: string): AiRunBreakdown[];
  /** 회원 한도 확인: 한 소유자의 기간 내 호출 수 (projects.owner_key 조인) */
  countByOwnerSince(ownerKey: string, fromIso: string): number;
  /** 한 소유자의 기간 내 AI 원가 합계 */
  sumByOwnerSince(ownerKey: string, fromIso: string): number;
  /** 관리자 호출 로그: 최신순 + 필터 */
  listRecent(limit: number, filter?: AiRunFilter): AiRunRecord[];
}

export interface AiRunDailyStat {
  day: string;
  runs: number;
  succeeded: number;
  failed: number;
  chargedKrw: number;
  avgMs: number;
}

export interface AiRunBreakdown {
  provider: string;
  model: string | null;
  runs: number;
  succeeded: number;
  failed: number;
  chargedKrw: number;
  avgMs: number;
}

export interface AiRunFilter {
  status?: AiRunRecord["status"];
  provider?: string;
  model?: string;
}

export interface AiRunOwnerRow {
  run: AiRunRecord;
  projectTitle: string | null;
  ownerKey: string | null;
  memberName: string | null;
  memberEmail: string | null;
}

export interface AiRunRecord {
  id: string;
  projectId: string;
  idempotencyKey: string;
  kind: "draft" | "block_edit" | "image_bg" | "translate" | "analyze" | "copy" | "ai_image";
  provider: string;
  model: string | null;
  status: "pending" | "succeeded" | "failed" | "budget_exceeded" | "unknown_outcome";
  scope: string | null;
  estimatedKrw: number;
  chargedKrw: number;
  result: string | null;
  error: string | null;
  needsReview: boolean;
  /** 호출 시작~종료 소요 시간(ms). 기록 전에는 0 */
  durationMs: number;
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

export interface PaymentRepository {
  create(payment: Payment): void;
  getByOrderId(orderId: string): Payment | null;
  get(id: string): Payment | null;
  listAll(limit?: number): Payment[];
  listByOwner(ownerKey: string): Payment[];
  update(
    id: string,
    patch: Partial<Pick<Payment, "status" | "paymentKey" | "receiptUrl" | "failureReason">> & {
      paidAt?: string | null;
      refundedAt?: string | null;
      refundReason?: string | null;
    },
  ): void;
}

export interface UserRepository {
  create(user: User): void;
  get(id: string): User | null;
  findByEmail(email: string): User | null;
  findByOwnerKey(ownerKey: string): User | null;
  list(): User[];
  update(
    id: string,
    patch: Partial<Pick<User, "name" | "email" | "passwordHash" | "ownerKey" | "status">> & { lastLoginAt?: string | null },
  ): void;
}

export interface BannerRepository {
  create(banner: FixedBanner): void;
  get(ownerKey: string, id: string): FixedBanner | null;
  listByOwner(ownerKey: string): FixedBanner[];
  update(
    ownerKey: string,
    id: string,
    patch: Partial<Pick<FixedBanner, "name" | "position" | "autoAttach" | "orderIndex">>,
  ): void;
  remove(ownerKey: string, id: string): void;
}

export interface SettingsRepository {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * 월별 사용량 누적 카운터(프로젝트 삭제로 줄지 않는다).
 * kind 예: "projects" — 이번 달에 만든 프로젝트 수(샘플 제외).
 */
export interface UsageCounterRepository {
  get(ownerKey: string, month: string, kind: string): number;
  /** 저장된 값보다 작으면 무시한다(한 번 올린 사용량은 줄지 않는다). */
  raise(ownerKey: string, month: string, kind: string, count: number): number;
  add(ownerKey: string, month: string, kind: string, amount: number): number;
  listMonth(month: string, kind: string): { ownerKey: string; count: number }[];
}

/* ─────────────── 2차: 일괄 제작 · 다국어 ─────────────── */

export interface BatchRepository {
  createJob(job: BatchJob): void;
  getJob(id: string): BatchJob | null;
  listJobs(ownerKey: string): BatchJob[];
  updateJob(id: string, patch: Partial<BatchJob>): void;
  insertRow(row: BatchRow): void;
  listRows(jobId: string): BatchRow[];
  getRow(id: string): BatchRow | null;
  updateRow(id: string, patch: Partial<BatchRow>): void;
  removeJob(id: string): void;
}

export interface LocalizationRepository {
  upsert(localization: Localization): void;
  get(projectId: string, locale: string): Localization | null;
  list(projectId: string): Localization[];
  update(projectId: string, locale: string, patch: Partial<Localization>): void;
  remove(projectId: string, locale: string): void;
}

/* ─────────────── 3차: 팀 · 알림 · 웹훅 · 게시 ─────────────── */

export interface TeamRepository {
  insert(member: TeamMember): void;
  list(ownerKey: string): TeamMember[];
  get(id: string): TeamMember | null;
  findByEmail(ownerKey: string, email: string): TeamMember | null;
  update(id: string, patch: Partial<TeamMember>): void;
}

export interface ReviewCommentRepository {
  insert(comment: ReviewComment): void;
  list(projectId: string): ReviewComment[];
}

export interface ApprovalLogRepository {
  insert(log: ApprovalLog): void;
  list(projectId: string): ApprovalLog[];
  listByOwner(ownerKey: string, limit?: number): ApprovalLog[];
}

export interface NotificationRepository {
  insert(notification: Notification): void;
  list(ownerKey: string, limit?: number): Notification[];
  unreadCount(ownerKey: string): number;
  markRead(ownerKey: string, id: string): void;
  markAllRead(ownerKey: string): void;
  reassignOwner(fromOwnerKey: string, toOwnerKey: string): number;
}

export interface WebhookRepository {
  insert(webhook: Webhook): void;
  list(ownerKey: string): Webhook[];
  get(id: string): Webhook | null;
  update(id: string, patch: Partial<Webhook>): void;
  remove(id: string): void;
  insertDelivery(delivery: WebhookDelivery): void;
  listDeliveries(webhookId: string, limit?: number): WebhookDelivery[];
  countDeliveriesSince(webhookId: string, sinceIso: string): number;
}

export interface PublishRepository {
  getConnection(ownerKey: string, channel: string): PublishConnection | null;
  listConnections(ownerKey: string): PublishConnection[];
  upsertConnection(connection: PublishConnection): void;
  insertHistory(history: PublishHistory): void;
  listHistory(projectId: string): PublishHistory[];
  getHistory(id: string): PublishHistory | null;
  updateHistory(id: string, patch: Partial<PublishHistory>): void;
}

export interface Repositories {
  projects: ProjectRepository;
  photos: PhotoRepository;
  derivatives: DerivativeRepository;
  facts: FactRepository;
  blocks: BlockRepository;
  versions: VersionRepository;
  aiCommands: AiCommandRepository;
  aiRuns: AiRunRepository;
  budget: BudgetRepository;
  outputs: OutputRepository;
  brandKits: BrandKitRepository;
  banners: BannerRepository;
  users: UserRepository;
  payments: PaymentRepository;
  settings: SettingsRepository;
  usage: UsageCounterRepository;
  batch: BatchRepository;
  localizations: LocalizationRepository;
  team: TeamRepository;
  comments: ReviewCommentRepository;
  approvals: ApprovalLogRepository;
  notifications: NotificationRepository;
  webhooks: WebhookRepository;
  publish: PublishRepository;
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
          `INSERT INTO projects (id, owner_key, title, status, template_id, channel_preset_id, brand_kit_id, dismissed_issues, created_at, updated_at, approved_at, downloaded_at, palette_json, is_sample)
           VALUES (@id, @ownerKey, @title, @status, @templateId, @channelPresetId, @brandKitId, @dismissedIssues, @createdAt, @updatedAt, @approvedAt, @downloadedAt, @paletteJson, @isSample)`,
        )
        .run({
          ...input,
          dismissedIssues: JSON.stringify(input.dismissedIssues ?? []),
          paletteJson: input.palette ? JSON.stringify(input.palette) : null,
          createdAt: timestamp,
          updatedAt: timestamp,
          approvedAt: input.approvedAt ?? null,
          downloadedAt: input.downloadedAt ?? null,
          isSample: input.isSample ? 1 : 0,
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
    reassignOwner: (fromOwnerKey, toOwnerKey) => {
      const result = this.db
        .prepare("UPDATE projects SET owner_key = ?, updated_at = ? WHERE owner_key = ?")
        .run(toOwnerKey, now(), fromOwnerKey);
      return Number(result.changes);
    },
    update: (id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      const map: Record<string, string> = {
        title: "title",
        status: "status",
        templateId: "template_id",
        channelPresetId: "channel_preset_id",
        brandKitId: "brand_kit_id",
        dismissedIssues: "dismissed_issues",
        approvedAt: "approved_at",
        downloadedAt: "downloaded_at",
        aiAnalysis: "ai_analysis",
        aiGeneration: "ai_generation",
        palette: "palette_json",
      };
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(key === "dismissedIssues" ? JSON.stringify(value ?? []) : key === "palette" ? (value ? JSON.stringify(value) : null) : value);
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
          `INSERT INTO photos (id, project_id, original_name, mime, width, height, bytes, role, role_source, warnings, order_index, created_at, provider, source_photo_id, ai_cut_kind, phash)
           VALUES (@id, @projectId, @originalName, @mime, @width, @height, @bytes, @role, @roleSource, @warnings, @orderIndex, @createdAt, @provider, @sourcePhotoId, @aiCutKind, @phash)`,
        )
        .run({
          ...photo,
          warnings: JSON.stringify(photo.warnings),
          provider: photo.provider ?? "",
          sourcePhotoId: photo.sourcePhotoId ?? null,
          aiCutKind: photo.aiCutKind ?? null,
          phash: photo.phash ?? null,
        });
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
          `INSERT INTO photo_derivatives (id, project_id, photo_id, kind, params, width, height, provider, staged, label, created_at)
           VALUES (@id, @projectId, @photoId, @kind, @params, @width, @height, @provider, @staged, @label, @createdAt)`,
        )
        .run({
          ...derivative,
          params: JSON.stringify(derivative.params),
          provider: derivative.provider ?? "local",
          staged: derivative.staged ? 1 : 0,
          label: derivative.label ?? "",
        });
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

  aiCommands: AiCommandRepository = {
    insert: (run) => {
      this.db
        .prepare(
          `INSERT INTO ai_command_runs (id, project_id, instruction, provider, model, summary, snapshot, undone, created_at)
           VALUES (@id, @projectId, @instruction, @provider, @model, @summary, @snapshot, @undone, @createdAt)`,
        )
        .run({
          ...run,
          summary: typeof run.summary === "string" ? run.summary : JSON.stringify(run.summary),
          snapshot: JSON.stringify(run.snapshot),
          undone: run.undone ? 1 : 0,
        });
    },
    list: (projectId, limit = 20) =>
      (this.db
        .prepare("SELECT * FROM ai_command_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?")
        .all(projectId, limit) as Row[]).map(mapAiCommandRun),
    get: (projectId, id) => {
      const row = this.db
        .prepare("SELECT * FROM ai_command_runs WHERE project_id = ? AND id = ?")
        .get(projectId, id) as Row | undefined;
      return row ? mapAiCommandRun(row) : null;
    },
    markUndone: (projectId, id) => {
      this.db
        .prepare("UPDATE ai_command_runs SET undone = 1 WHERE project_id = ? AND id = ?")
        .run(projectId, id);
    },
    latestUndoable: (projectId) => {
      const row = this.db
        .prepare("SELECT * FROM ai_command_runs WHERE project_id = ? AND undone = 0 ORDER BY created_at DESC LIMIT 1")
        .get(projectId) as Row | undefined;
      return row ? mapAiCommandRun(row) : null;
    },
  };

  aiRuns: AiRunRepository = {
    insert: (run) => {
      this.db
        .prepare(
          `INSERT INTO ai_runs (id, project_id, idempotency_key, kind, provider, model, status, scope, estimated_krw, charged_krw, result, error, needs_review, duration_ms, created_at, updated_at)
           VALUES (@id, @projectId, @idempotencyKey, @kind, @provider, @model, @status, @scope, @estimatedKrw, @chargedKrw, @result, @error, @needsReview, @durationMs, @createdAt, @updatedAt)`,
        )
        .run({ ...run, needsReview: run.needsReview ? 1 : 0, durationMs: run.durationMs ?? 0 });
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
        durationMs: "duration_ms",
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
    countAll: () => {
      const row = this.db.prepare("SELECT COUNT(*) AS count FROM ai_runs").get() as { count: number };
      return row.count;
    },
    sumChargedSince: (fromIso) => {
      const row = this.db
        .prepare("SELECT COALESCE(SUM(charged_krw), 0) AS total FROM ai_runs WHERE status = 'succeeded' AND created_at >= ?")
        .get(fromIso) as { total: number };
      return Number(row.total);
    },
    countSince: (fromIso) => {
      const row = this.db.prepare("SELECT COUNT(*) AS count FROM ai_runs WHERE created_at >= ?").get(fromIso) as {
        count: number;
      };
      return row.count;
    },
    dailySeries: (fromIso) =>
      (this.db
        .prepare(
          `SELECT substr(created_at, 1, 10) AS day,
                  COUNT(*) AS runs,
                  SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded,
                  SUM(CASE WHEN status IN ('failed','budget_exceeded') THEN 1 ELSE 0 END) AS failed,
                  COALESCE(SUM(charged_krw), 0) AS charged_krw,
                  COALESCE(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END), 0) AS avg_ms
           FROM ai_runs
           WHERE created_at >= ?
           GROUP BY day
           ORDER BY day ASC`,
        )
        .all(fromIso) as Row[]).map((row) => ({
        day: String(row.day),
        runs: Number(row.runs),
        succeeded: Number(row.succeeded),
        failed: Number(row.failed),
        chargedKrw: Number(row.charged_krw),
        avgMs: Math.round(Number(row.avg_ms)),
      })),
    breakdownSince: (fromIso) =>
      (this.db
        .prepare(
          `SELECT provider, model,
                  COUNT(*) AS runs,
                  SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded,
                  SUM(CASE WHEN status IN ('failed','budget_exceeded') THEN 1 ELSE 0 END) AS failed,
                  COALESCE(SUM(charged_krw), 0) AS charged_krw,
                  COALESCE(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END), 0) AS avg_ms
           FROM ai_runs
           WHERE created_at >= ?
           GROUP BY provider, model
           ORDER BY runs DESC`,
        )
        .all(fromIso) as Row[]).map((row) => ({
        provider: String(row.provider),
        model: row.model ? String(row.model) : null,
        runs: Number(row.runs),
        succeeded: Number(row.succeeded),
        failed: Number(row.failed),
        chargedKrw: Number(row.charged_krw),
        avgMs: Math.round(Number(row.avg_ms)),
      })),
    countByOwnerSince: (ownerKey, fromIso) => {
      const row = this.db
        .prepare(
          `SELECT COUNT(*) AS count FROM ai_runs r
           JOIN projects p ON p.id = r.project_id
           WHERE p.owner_key = ? AND r.created_at >= ?`,
        )
        .get(ownerKey, fromIso) as { count: number };
      return row.count;
    },
    sumByOwnerSince: (ownerKey, fromIso) => {
      const row = this.db
        .prepare(
          `SELECT COALESCE(SUM(r.charged_krw), 0) AS total FROM ai_runs r
           JOIN projects p ON p.id = r.project_id
           WHERE p.owner_key = ? AND r.created_at >= ?`,
        )
        .get(ownerKey, fromIso) as { total: number };
      return Number(row.total);
    },
    listRecent: (limit, filter) => {
      const where: string[] = [];
      const values: unknown[] = [];
      if (filter?.status) {
        where.push("status = ?");
        values.push(filter.status);
      }
      if (filter?.provider) {
        where.push("provider = ?");
        values.push(filter.provider);
      }
      if (filter?.model) {
        where.push("model = ?");
        values.push(filter.model);
      }
      const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
      values.push(Math.max(1, Math.min(500, limit)));
      return (this.db
        .prepare(`SELECT * FROM ai_runs ${clause} ORDER BY created_at DESC LIMIT ?`)
        .all(...values) as Row[]).map(mapAiRun);
    },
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

  batch: BatchRepository = {
    createJob: (job) => {
      this.db
        .prepare(
          `INSERT INTO batch_jobs (id, owner_key, name, source_name, status, mapping, rows_total, rows_done, rows_failed, created_at, updated_at)
           VALUES (@id, @ownerKey, @name, @sourceName, @status, @mapping, @rowsTotal, @rowsDone, @rowsFailed, @createdAt, @updatedAt)`,
        )
        .run({ ...job, mapping: JSON.stringify(job.mapping) });
    },
    getJob: (id) => {
      const row = this.db.prepare("SELECT * FROM batch_jobs WHERE id = ?").get(id) as Row | undefined;
      return row ? mapBatchJob(row) : null;
    },
    listJobs: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM batch_jobs WHERE owner_key = ? ORDER BY created_at DESC")
        .all(ownerKey) as Row[]).map(mapBatchJob),
    updateJob: (id, patch) => {
      const map: Record<string, string> = {
        name: "name",
        status: "status",
        mapping: "mapping",
        rowsTotal: "rows_total",
        rowsDone: "rows_done",
        rowsFailed: "rows_failed",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(key === "mapping" ? JSON.stringify(value ?? {}) : value);
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE batch_jobs SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
    insertRow: (row) => {
      this.db
        .prepare(
          `INSERT INTO batch_rows (id, job_id, row_index, sku, name, status, payload, photo_refs, project_id, error, attempts, created_at, updated_at)
           VALUES (@id, @jobId, @rowIndex, @sku, @name, @status, @payload, @photoRefs, @projectId, @error, @attempts, @createdAt, @updatedAt)`,
        )
        .run({
          ...row,
          payload: JSON.stringify(row.payload ?? {}),
          photoRefs: JSON.stringify(row.photoRefs ?? []),
          projectId: row.projectId ?? null,
          error: row.error ?? null,
        });
    },
    listRows: (jobId) =>
      (this.db.prepare("SELECT * FROM batch_rows WHERE job_id = ? ORDER BY row_index").all(jobId) as Row[]).map(
        mapBatchRow,
      ),
    getRow: (id) => {
      const row = this.db.prepare("SELECT * FROM batch_rows WHERE id = ?").get(id) as Row | undefined;
      return row ? mapBatchRow(row) : null;
    },
    updateRow: (id, patch) => {
      const map: Record<string, string> = {
        sku: "sku",
        name: "name",
        status: "status",
        payload: "payload",
        photoRefs: "photo_refs",
        projectId: "project_id",
        error: "error",
        attempts: "attempts",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(
          key === "payload" || key === "photoRefs" ? JSON.stringify(value ?? (key === "payload" ? {} : [])) : value,
        );
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE batch_rows SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
    removeJob: (id) => {
      this.db.prepare("DELETE FROM batch_jobs WHERE id = ?").run(id);
    },
  };

  localizations: LocalizationRepository = {
    upsert: (localization) => {
      this.db
        .prepare(
          `INSERT INTO localizations (id, project_id, locale, status, title, blocks, facts, conversions, provider, created_at, updated_at)
           VALUES (@id, @projectId, @locale, @status, @title, @blocks, @facts, @conversions, @provider, @createdAt, @updatedAt)
           ON CONFLICT(project_id, locale) DO UPDATE SET
             status = excluded.status, title = excluded.title, blocks = excluded.blocks,
             facts = excluded.facts, conversions = excluded.conversions, provider = excluded.provider,
             updated_at = excluded.updated_at`,
        )
        .run({
          ...localization,
          blocks: JSON.stringify(localization.blocks),
          facts: JSON.stringify(localization.facts),
          conversions: JSON.stringify(localization.conversions),
        });
    },
    get: (projectId, locale) => {
      const row = this.db
        .prepare("SELECT * FROM localizations WHERE project_id = ? AND locale = ?")
        .get(projectId, locale) as Row | undefined;
      return row ? mapLocalization(row) : null;
    },
    list: (projectId) =>
      (this.db.prepare("SELECT * FROM localizations WHERE project_id = ? ORDER BY locale").all(projectId) as Row[]).map(
        mapLocalization,
      ),
    update: (projectId, locale, patch) => {
      const map: Record<string, string> = {
        status: "status",
        title: "title",
        blocks: "blocks",
        facts: "facts",
        conversions: "conversions",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(
          key === "blocks" || key === "facts" || key === "conversions" ? JSON.stringify(value ?? []) : value,
        );
      }
      fields.push("updated_at = ?");
      values.push(now(), projectId, locale);
      this.db
        .prepare(`UPDATE localizations SET ${fields.join(", ")} WHERE project_id = ? AND locale = ?`)
        .run(...values);
    },
    remove: (projectId, locale) => {
      this.db.prepare("DELETE FROM localizations WHERE project_id = ? AND locale = ?").run(projectId, locale);
    },
  };

  team: TeamRepository = {
    insert: (member) => {
      this.db
        .prepare(
          `INSERT INTO team_members (id, owner_key, name, email, role, status, created_at, updated_at)
           VALUES (@id, @ownerKey, @name, @email, @role, @status, @createdAt, @updatedAt)`,
        )
        .run(member);
    },
    list: (ownerKey) =>
      (this.db.prepare("SELECT * FROM team_members WHERE owner_key = ? ORDER BY created_at").all(ownerKey) as Row[]).map(
        mapTeamMember,
      ),
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM team_members WHERE id = ?").get(id) as Row | undefined;
      return row ? mapTeamMember(row) : null;
    },
    findByEmail: (ownerKey, email) => {
      const row = this.db
        .prepare("SELECT * FROM team_members WHERE owner_key = ? AND lower(email) = lower(?)")
        .get(ownerKey, email) as Row | undefined;
      return row ? mapTeamMember(row) : null;
    },
    update: (id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const key of ["name", "email", "role", "status"] as const) {
        if (!(key in patch)) continue;
        fields.push(`${key} = ?`);
        values.push((patch as Record<string, unknown>)[key]);
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE team_members SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
  };

  comments: ReviewCommentRepository = {
    insert: (comment) => {
      this.db
        .prepare(
          `INSERT INTO review_comments (id, project_id, author, role, body, created_at)
           VALUES (@id, @projectId, @author, @role, @body, @createdAt)`,
        )
        .run(comment);
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM review_comments WHERE project_id = ? ORDER BY created_at")
        .all(projectId) as Row[]).map(mapReviewComment),
  };

  approvals: ApprovalLogRepository = {
    insert: (log) => {
      this.db
        .prepare(
          `INSERT INTO approval_logs (id, project_id, owner_key, actor, role, action, detail, created_at)
           VALUES (@id, @projectId, @ownerKey, @actor, @role, @action, @detail, @createdAt)`,
        )
        .run({ ...log, projectId: log.projectId ?? null, detail: log.detail ?? null });
    },
    list: (projectId) =>
      (this.db
        .prepare("SELECT * FROM approval_logs WHERE project_id = ? ORDER BY created_at DESC")
        .all(projectId) as Row[]).map(mapApprovalLog),
    listByOwner: (ownerKey, limit = 50) =>
      (this.db
        .prepare("SELECT * FROM approval_logs WHERE owner_key = ? ORDER BY created_at DESC LIMIT ?")
        .all(ownerKey, limit) as Row[]).map(mapApprovalLog),
  };

  notifications: NotificationRepository = {
    insert: (notification) => {
      this.db
        .prepare(
          `INSERT INTO notifications (id, owner_key, project_id, kind, title, body, link, read, created_at)
           VALUES (@id, @ownerKey, @projectId, @kind, @title, @body, @link, @read, @createdAt)`,
        )
        .run({
          ...notification,
          projectId: notification.projectId ?? null,
          link: notification.link ?? null,
          read: notification.read ? 1 : 0,
        });
    },
    list: (ownerKey, limit = 50) =>
      (this.db
        .prepare("SELECT * FROM notifications WHERE owner_key = ? ORDER BY created_at DESC LIMIT ?")
        .all(ownerKey, limit) as Row[]).map(mapNotification),
    unreadCount: (ownerKey) => {
      const row = this.db
        .prepare("SELECT COUNT(*) AS count FROM notifications WHERE owner_key = ? AND read = 0")
        .get(ownerKey) as { count: number };
      return row.count;
    },
    markRead: (ownerKey, id) => {
      this.db.prepare("UPDATE notifications SET read = 1 WHERE owner_key = ? AND id = ?").run(ownerKey, id);
    },
    markAllRead: (ownerKey) => {
      this.db.prepare("UPDATE notifications SET read = 1 WHERE owner_key = ?").run(ownerKey);
    },
    reassignOwner: (fromOwnerKey, toOwnerKey) => {
      const result = this.db
        .prepare("UPDATE notifications SET owner_key = ? WHERE owner_key = ?")
        .run(toOwnerKey, fromOwnerKey);
      return Number(result.changes);
    },
  };

  webhooks: WebhookRepository = {
    insert: (webhook) => {
      this.db
        .prepare(
          `INSERT INTO webhooks (id, owner_key, url, events, secret, active, created_at, updated_at)
           VALUES (@id, @ownerKey, @url, @events, @secret, @active, @createdAt, @updatedAt)`,
        )
        .run({ ...webhook, events: JSON.stringify(webhook.events), active: webhook.active ? 1 : 0 });
    },
    list: (ownerKey) =>
      (this.db.prepare("SELECT * FROM webhooks WHERE owner_key = ? ORDER BY created_at").all(ownerKey) as Row[]).map(
        mapWebhook,
      ),
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM webhooks WHERE id = ?").get(id) as Row | undefined;
      return row ? mapWebhook(row) : null;
    },
    update: (id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      if ("active" in patch) {
        fields.push("active = ?");
        values.push(patch.active ? 1 : 0);
      }
      if ("url" in patch) {
        fields.push("url = ?");
        values.push(patch.url);
      }
      if ("events" in patch) {
        fields.push("events = ?");
        values.push(JSON.stringify(patch.events ?? []));
      }
      fields.push("updated_at = ?");
      values.push(now(), id);
      this.db.prepare(`UPDATE webhooks SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
    remove: (id) => {
      this.db.prepare("DELETE FROM webhooks WHERE id = ?").run(id);
    },
    insertDelivery: (delivery) => {
      this.db
        .prepare(
          `INSERT INTO webhook_deliveries (id, webhook_id, event, status, status_code, signature, payload, error, created_at)
           VALUES (@id, @webhookId, @event, @status, @statusCode, @signature, @payload, @error, @createdAt)`,
        )
        .run({
          ...delivery,
          statusCode: delivery.statusCode ?? null,
          signature: delivery.signature ?? null,
          error: delivery.error ?? null,
        });
    },
    listDeliveries: (webhookId, limit = 20) =>
      (this.db
        .prepare("SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT ?")
        .all(webhookId, limit) as Row[]).map(mapWebhookDelivery),
    countDeliveriesSince: (webhookId, sinceIso) => {
      const row = this.db
        .prepare("SELECT COUNT(*) AS count FROM webhook_deliveries WHERE webhook_id = ? AND created_at >= ?")
        .get(webhookId, sinceIso) as { count: number };
      return row.count;
    },
  };

  publish: PublishRepository = {
    getConnection: (ownerKey, channel) => {
      const row = this.db
        .prepare("SELECT * FROM publish_connections WHERE owner_key = ? AND channel = ?")
        .get(ownerKey, channel) as Row | undefined;
      return row ? mapPublishConnection(row) : null;
    },
    listConnections: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM publish_connections WHERE owner_key = ? ORDER BY channel")
        .all(ownerKey) as Row[]).map(mapPublishConnection),
    upsertConnection: (connection) => {
      this.db
        .prepare(
          `INSERT INTO publish_connections (id, owner_key, channel, status, api_key_masked, api_key_secret, extra, created_at, updated_at)
           VALUES (@id, @ownerKey, @channel, @status, @apiKeyMasked, @apiKeySecret, @extra, @createdAt, @updatedAt)
           ON CONFLICT(owner_key, channel) DO UPDATE SET
             status = excluded.status, api_key_masked = excluded.api_key_masked,
             api_key_secret = excluded.api_key_secret, extra = excluded.extra, updated_at = excluded.updated_at`,
        )
        .run({
          ...connection,
          apiKeyMasked: connection.apiKeyMasked ?? null,
          apiKeySecret: null,
          extra: JSON.stringify(connection.extra ?? {}),
        });
    },
    insertHistory: (history) => {
      this.db
        .prepare(
          `INSERT INTO publish_history (id, project_id, owner_key, channel, mode, status, version, snapshot, message, created_at)
           VALUES (@id, @projectId, @ownerKey, @channel, @mode, @status, @version, @snapshot, @message, @createdAt)`,
        )
        .run({ ...history, snapshot: JSON.stringify(history.snapshot), message: history.message ?? null });
    },
    listHistory: (projectId) =>
      (this.db
        .prepare("SELECT * FROM publish_history WHERE project_id = ? ORDER BY created_at DESC")
        .all(projectId) as Row[]).map(mapPublishHistory),
    getHistory: (id) => {
      const row = this.db.prepare("SELECT * FROM publish_history WHERE id = ?").get(id) as Row | undefined;
      return row ? mapPublishHistory(row) : null;
    },
    updateHistory: (id, patch) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      if ("status" in patch) {
        fields.push("status = ?");
        values.push(patch.status);
      }
      if ("message" in patch) {
        fields.push("message = ?");
        values.push(patch.message ?? null);
      }
      fields.push("created_at = created_at");
      values.push(id);
      this.db.prepare(`UPDATE publish_history SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
  };

  transaction = <T,>(fn: () => T): T => this.db.transaction(fn)();

  payments: PaymentRepository = {
    create: (payment) => {
      this.db
        .prepare(
          `INSERT INTO payments (id, order_id, owner_key, user_id, item_kind, item_id, item_name, amount_krw, provider, mode, status, payment_key, receipt_url, failure_reason, created_at, paid_at)
           VALUES (@id, @orderId, @ownerKey, @userId, @itemKind, @itemId, @itemName, @amountKrw, @provider, @mode, @status, @paymentKey, @receiptUrl, @failureReason, @createdAt, @paidAt)`,
        )
        .run(payment);
    },
    getByOrderId: (orderId) => {
      const row = this.db.prepare("SELECT * FROM payments WHERE order_id = ?").get(orderId) as Row | undefined;
      return row ? mapPayment(row) : null;
    },
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM payments WHERE id = ?").get(id) as Row | undefined;
      return row ? mapPayment(row) : null;
    },
    listAll: (limit = 200) =>
      (this.db.prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT ?").all(limit) as Row[]).map(mapPayment),
    listByOwner: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM payments WHERE owner_key = ? ORDER BY created_at DESC LIMIT 100")
        .all(ownerKey) as Row[]).map(mapPayment),
    update: (id, patch) => {
      const map: Record<string, string> = {
        status: "status",
        paymentKey: "payment_key",
        receiptUrl: "receipt_url",
        failureReason: "failure_reason",
        paidAt: "paid_at",
        refundedAt: "refunded_at",
        refundReason: "refund_reason",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        values.push((patch as Record<string, unknown>)[key] ?? null);
      }
      if (fields.length === 0) return;
      values.push(id);
      this.db.prepare(`UPDATE payments SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
  };

  users: UserRepository = {
    create: (user) => {
      this.db
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, owner_key, status, created_at, last_login_at)
           VALUES (@id, @email, @name, @passwordHash, @ownerKey, @status, @createdAt, @lastLoginAt)`,
        )
        .run({ ...user, lastLoginAt: user.lastLoginAt ?? null });
    },
    get: (id) => {
      const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as Row | undefined;
      return row ? mapUser(row) : null;
    },
    findByEmail: (email) => {
      const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as Row | undefined;
      return row ? mapUser(row) : null;
    },
    findByOwnerKey: (ownerKey) => {
      const row = this.db.prepare("SELECT * FROM users WHERE owner_key = ?").get(ownerKey) as Row | undefined;
      return row ? mapUser(row) : null;
    },
    list: () => (this.db.prepare("SELECT * FROM users ORDER BY created_at ASC").all() as Row[]).map(mapUser),
    update: (id, patch) => {
      const map: Record<string, string> = {
        name: "name",
        email: "email",
        passwordHash: "password_hash",
        ownerKey: "owner_key",
        status: "status",
        lastLoginAt: "last_login_at",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        values.push((patch as Record<string, unknown>)[key] ?? null);
      }
      if (fields.length === 0) return;
      values.push(id);
      this.db.prepare(`UPDATE users SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    },
  };

  banners: BannerRepository = {
    create: (banner) => {
      this.db
        .prepare(
          `INSERT INTO fixed_banners (id, owner_key, name, position, auto_attach, order_index, mime, width, height, bytes, created_at, updated_at)
           VALUES (@id, @ownerKey, @name, @position, @autoAttach, @orderIndex, @mime, @width, @height, @bytes, @createdAt, @updatedAt)`,
        )
        .run({
          ...banner,
          autoAttach: banner.autoAttach ? 1 : 0,
        });
    },
    get: (ownerKey, id) => {
      const row = this.db
        .prepare("SELECT * FROM fixed_banners WHERE owner_key = ? AND id = ?")
        .get(ownerKey, id) as Row | undefined;
      return row ? mapBanner(row) : null;
    },
    listByOwner: (ownerKey) =>
      (this.db
        .prepare("SELECT * FROM fixed_banners WHERE owner_key = ? ORDER BY order_index ASC, created_at ASC")
        .all(ownerKey) as Row[]).map(mapBanner),
    update: (ownerKey, id, patch) => {
      const map: Record<string, string> = {
        name: "name",
        position: "position",
        autoAttach: "auto_attach",
        orderIndex: "order_index",
      };
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        fields.push(`${column} = ?`);
        const value = (patch as Record<string, unknown>)[key];
        values.push(key === "autoAttach" ? (value ? 1 : 0) : value);
      }
      if (fields.length === 0) return;
      fields.push("updated_at = ?");
      values.push(now(), ownerKey, id);
      this.db
        .prepare(`UPDATE fixed_banners SET ${fields.join(", ")} WHERE owner_key = ? AND id = ?`)
        .run(...values);
    },
    remove: (ownerKey, id) => {
      this.db.prepare("DELETE FROM fixed_banners WHERE owner_key = ? AND id = ?").run(ownerKey, id);
    },
  };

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
    remove: (key) => {
      this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
    },
  };

  usage: UsageCounterRepository = {
    get: (ownerKey, month, kind) => {
      const row = this.db
        .prepare("SELECT count FROM usage_counters WHERE owner_key = ? AND month = ? AND kind = ?")
        .get(ownerKey, month, kind) as { count: number } | undefined;
      return Number(row?.count ?? 0) || 0;
    },
    raise: (ownerKey, month, kind, count) => {
      // GREATEST 처럼: 저장값과 비교해 큰 값만 남긴다.
      this.db
        .prepare(
          `INSERT INTO usage_counters (owner_key, month, kind, count, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(owner_key, month, kind) DO UPDATE SET
             count = MAX(usage_counters.count, excluded.count),
             updated_at = excluded.updated_at`,
        )
        .run(ownerKey, month, kind, Math.max(0, Math.trunc(count)), now());
      return this.usage.get(ownerKey, month, kind);
    },
    add: (ownerKey, month, kind, amount) => {
      const delta = Math.trunc(amount);
      if (delta === 0) return this.usage.get(ownerKey, month, kind);
      this.db
        .prepare(
          `INSERT INTO usage_counters (owner_key, month, kind, count, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(owner_key, month, kind) DO UPDATE SET
             count = MAX(0, usage_counters.count + excluded.count),
             updated_at = excluded.updated_at`,
        )
        .run(ownerKey, month, kind, delta, now());
      return this.usage.get(ownerKey, month, kind);
    },
    listMonth: (month, kind) =>
      (this.db
        .prepare("SELECT owner_key, count FROM usage_counters WHERE month = ? AND kind = ?")
        .all(month, kind) as { owner_key: string; count: number }[]).map((row) => ({
        ownerKey: String(row.owner_key),
        count: Number(row.count) || 0,
      })),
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
    aiAnalysis: (row.ai_analysis as string | null) ?? null,
    aiGeneration: (row.ai_generation as string | null) ?? null,
    palette: row.palette_json ? (JSON.parse(String(row.palette_json)) as Project["palette"]) : null,
    isSample: Number(row.is_sample ?? 0) === 1,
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
    provider: (row.provider as string | null) ?? null,
    sourcePhotoId: (row.source_photo_id as string | null) ?? null,
    aiCutKind: (row.ai_cut_kind as string | null) ?? null,
    phash: (row.phash as string | null) ?? null,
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
    provider: String(row.provider ?? "local"),
    staged: Number(row.staged ?? 0) === 1,
    label: String(row.label ?? ""),
    createdAt: String(row.created_at),
  };
}

function mapBatchJob(row: Row): BatchJob {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    name: String(row.name),
    sourceName: String(row.source_name),
    status: row.status as BatchJob["status"],
    mapping: JSON.parse(String(row.mapping ?? "{}")) as BatchJob["mapping"],
    rowsTotal: Number(row.rows_total),
    rowsDone: Number(row.rows_done),
    rowsFailed: Number(row.rows_failed),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapBatchRow(row: Row): BatchRow {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    rowIndex: Number(row.row_index),
    sku: String(row.sku),
    name: String(row.name),
    status: row.status as BatchRow["status"],
    payload: JSON.parse(String(row.payload ?? "{}")) as BatchRow["payload"],
    photoRefs: JSON.parse(String(row.photo_refs ?? "[]")) as string[],
    projectId: (row.project_id as string | null) ?? null,
    error: (row.error as string | null) ?? null,
    attempts: Number(row.attempts),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapLocalization(row: Row): Localization {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    locale: row.locale as Localization["locale"],
    status: row.status as Localization["status"],
    title: String(row.title),
    blocks: JSON.parse(String(row.blocks ?? "[]")) as AnyBlock[],
    facts: JSON.parse(String(row.facts ?? "[]")) as Fact[],
    conversions: JSON.parse(String(row.conversions ?? "[]")) as Localization["conversions"],
    provider: String(row.provider),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTeamMember(row: Row): TeamMember {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    name: String(row.name),
    email: String(row.email),
    role: row.role as TeamMember["role"],
    status: row.status as TeamMember["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapReviewComment(row: Row): ReviewComment {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    author: String(row.author),
    role: row.role as ReviewComment["role"],
    body: String(row.body),
    createdAt: String(row.created_at),
  };
}

function mapApprovalLog(row: Row): ApprovalLog {
  return {
    id: String(row.id),
    projectId: (row.project_id as string | null) ?? null,
    ownerKey: String(row.owner_key),
    actor: String(row.actor),
    role: row.role as ApprovalLog["role"],
    action: row.action as ApprovalLog["action"],
    detail: (row.detail as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function mapNotification(row: Row): Notification {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    projectId: (row.project_id as string | null) ?? null,
    kind: row.kind as Notification["kind"],
    title: String(row.title),
    body: String(row.body),
    link: (row.link as string | null) ?? null,
    read: Number(row.read) === 1,
    createdAt: String(row.created_at),
  };
}

function mapWebhook(row: Row): Webhook {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    url: String(row.url),
    events: JSON.parse(String(row.events ?? "[]")) as WebhookEvent[],
    secret: String(row.secret),
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapWebhookDelivery(row: Row): WebhookDelivery {
  return {
    id: String(row.id),
    webhookId: String(row.webhook_id),
    event: String(row.event),
    status: row.status as WebhookDelivery["status"],
    statusCode: row.status_code === null || row.status_code === undefined ? null : Number(row.status_code),
    signature: (row.signature as string | null) ?? null,
    payload: String(row.payload),
    error: (row.error as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function mapPublishConnection(row: Row): PublishConnection {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    channel: row.channel as PublishConnection["channel"],
    status: row.status as PublishConnection["status"],
    apiKeyMasked: (row.api_key_masked as string | null) ?? null,
    extra: JSON.parse(String(row.extra ?? "{}")) as Record<string, string>,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPublishHistory(row: Row): PublishHistory {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    ownerKey: String(row.owner_key),
    channel: row.channel as PublishHistory["channel"],
    mode: row.mode as PublishHistory["mode"],
    status: row.status as PublishHistory["status"],
    version: Number(row.version),
    snapshot: JSON.parse(String(row.snapshot)) as PublishHistory["snapshot"],
    message: (row.message as string | null) ?? null,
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

function mapAiCommandRun(row: Row): AiCommandRun {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    instruction: String(row.instruction),
    provider: String(row.provider),
    model: (row.model as string | null) ?? null,
    summary: String(row.summary ?? "[]"),
    snapshot: JSON.parse(String(row.snapshot)) as AiCommandSnapshot,
    undone: Number(row.undone ?? 0) === 1,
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
    durationMs: Number(row.duration_ms ?? 0),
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

function mapPayment(row: Row): Payment {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    ownerKey: String(row.owner_key),
    userId: row.user_id ? String(row.user_id) : null,
    itemKind: String(row.item_kind) === "credit" ? "credit" : "plan",
    itemId: String(row.item_id),
    itemName: String(row.item_name),
    amountKrw: Number(row.amount_krw),
    provider: String(row.provider),
    mode: String(row.mode),
    status: String(row.status) as PaymentStatus,
    paymentKey: row.payment_key ? String(row.payment_key) : null,
    receiptUrl: row.receipt_url ? String(row.receipt_url) : null,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    createdAt: String(row.created_at),
    paidAt: row.paid_at ? String(row.paid_at) : null,
    refundedAt: row.refunded_at ? String(row.refunded_at) : null,
    refundReason: row.refund_reason ? String(row.refund_reason) : null,
  };
}

function mapUser(row: Row): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    passwordHash: String(row.password_hash),
    ownerKey: String(row.owner_key),
    status: (String(row.status) === "suspended" ? "suspended" : "active") as UserStatus,
    createdAt: String(row.created_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

function mapBanner(row: Row): FixedBanner {
  return {
    id: String(row.id),
    ownerKey: String(row.owner_key),
    name: String(row.name),
    position: (String(row.position) === "top" ? "top" : "bottom") as BannerPosition,
    autoAttach: Number(row.auto_attach) === 1,
    orderIndex: Number(row.order_index),
    mime: String(row.mime),
    width: Number(row.width),
    height: Number(row.height),
    bytes: Number(row.bytes),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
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
