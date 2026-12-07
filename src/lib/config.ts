import path from "node:path";

function resolveFromCwd(value: string | undefined, fallback: string): string {
  const target = value?.trim() || fallback;
  return path.isAbsolute(target) ? target : path.resolve(process.cwd(), target);
}

const dataDir = resolveFromCwd(process.env.NDP_DATA_DIR, "./data");

export const APP_NAME = "누구나 상세 페이지";
export const APP_SLUG = "nuguna-detail-page";

export const config = {
  appName: APP_NAME,
  appSlug: APP_SLUG,
  dataDir,
  dbPath: resolveFromCwd(process.env.NDP_DB_PATH, path.join(dataDir, `${APP_SLUG}.db`)),
  storageDir: resolveFromCwd(process.env.NDP_STORAGE_DIR, path.join(dataDir, `${APP_SLUG}-storage`)),
  maxUploadBytes: Number(process.env.NDP_MAX_UPLOAD_MB || 15) * 1024 * 1024,
  aiMode: process.env.NDP_AI_MODE === "enabled" ? ("enabled" as const) : ("disabled" as const),
  monthlyBudgetKrw: Number(process.env.NDP_AI_MONTHLY_BUDGET_KRW ?? 0),
  aiModel: process.env.NDP_AI_MODEL || "claude-sonnet-4-5",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
};

export function hasAnthropicKey(): boolean {
  return config.anthropicKey.trim().length > 0;
}
