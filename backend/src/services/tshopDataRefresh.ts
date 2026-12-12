import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { config } from "../config";
import { ensureBundledManagementData, managementDataAvailable, managementDb, prepareManagementDbReplace } from "../db";
import { MAX_SOURCE_BYTES, readScheduledExport, sourceGenerationPath, stageScheduledExport } from "./scheduledDataBatch";
import { notifyDataChanged } from "../ai/dataChangeEvents";
import type { AnalysisTriggerSource } from "../ai/analysisTypes";
import { buildTshopData, refreshTshopSourceData, TSHOP_SOURCE_FILES, type TshopBuildResult, type TshopSourceKey } from "../scripts/buildTshopData";
import { compareSourceSchema, validateTshopSourceBuffer } from "./tshopSourceValidation";
import { sourceSchemaRegistry } from "./sourceSchemaRegistry";
import { ROW_SOURCE_CONTRACTS } from "./tshopSourceContracts";
import { governanceRepository } from "../governance/governanceRepository";

export interface TshopSourceStatus {
  key: TshopSourceKey;
  fileName: string;
  present: boolean;
  sizeBytes: number | null;
  updatedAt: string | null;
  expectedColumns: number | null;
  schemaPinned: boolean;
}

export interface TshopRefreshResult extends TshopBuildResult {
  success: true;
  dataVersion: string;
  analysisScheduled: boolean;
  unchanged?: boolean;
}

export type TshopRefreshPhase = "idle" | "queued" | "running" | "completed" | "failed";

interface RefreshOptions {
  source: AnalysisTriggerSource;
  actor: string;
  sourceKey?: TshopSourceKey;
  scheduledSlot?: string;
  uploadGeneration?: string;
}

export interface TshopRefreshStatus {
  phase: TshopRefreshPhase;
  inProgress: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  result: TshopRefreshResult | null;
  trigger?: AnalysisTriggerSource;
  recoveryOptions?: RefreshOptions;
  recoveryAttempts?: number;
}

const SOURCE_DATASETS: Record<TshopSourceKey, string[]> = {
  sales: ["sales", "targets"],
  receivables: ["receivables"],
  club: ["club"],
  pnlSummary: ["pnl"],
  pnlDetail: ["pnl"],
};

const REFRESH_STATUS_PATH = path.join(config.appDataDir, "tshop-refresh-status.json");

function statusFromDisk(): TshopRefreshStatus | null {
  try {
    if (!fs.existsSync(REFRESH_STATUS_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(REFRESH_STATUS_PATH, "utf8")) as Partial<TshopRefreshStatus>;
    if (!parsed.phase || typeof parsed.inProgress !== "boolean") return null;
    if (parsed.inProgress) {
      if (parsed.recoveryOptions && (parsed.recoveryAttempts ?? 0) < 2) return { phase: "queued", inProgress: true, startedAt: parsed.startedAt ?? null, finishedAt: null, error: null, result: null, recoveryOptions: parsed.recoveryOptions, recoveryAttempts: (parsed.recoveryAttempts ?? 0) + 1 };
      return {
        phase: "failed",
        inProgress: false,
        startedAt: parsed.startedAt ?? null,
        finishedAt: new Date().toISOString(),
        error: "پردازش قبلی با راه‌اندازی مجدد سرور قطع شد؛ فایل ذخیره شده و بازسازی را می‌توانید دوباره اجرا کنید.",
        result: null,
      };
    }
    return {
      phase: parsed.phase,
      trigger: parsed.trigger,
      inProgress: false,
      startedAt: parsed.startedAt ?? null,
      finishedAt: parsed.finishedAt ?? null,
      error: parsed.error ?? null,
      result: parsed.result ?? null,
    };
  } catch {
    return null;
  }
}

function persistStatus(status: TshopRefreshStatus): void {
  try {
    fs.mkdirSync(config.appDataDir, { recursive: true });
    const temporary = `${REFRESH_STATUS_PATH}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(status), { flag: "w" });
    fs.renameSync(temporary, REFRESH_STATUS_PATH);
  } catch (error) {
    // شکست ثبت وضعیت نباید نسخه سالم داده یا خود ETL را خراب کند.
    console.warn("[data-refresh] status persistence failed", error);
  }
}

let activeRefresh: Promise<TshopRefreshResult> | null = null;
let refreshQueued = false;
let rollbackActive = false;
let refreshStatus: TshopRefreshStatus = statusFromDisk() ?? {
  phase: "idle",
  inProgress: false,
  startedAt: null,
  finishedAt: null,
  error: null,
  result: null,
};

function setRefreshStatus(status: TshopRefreshStatus): void {
  refreshStatus = status;
  persistStatus(status);
}

// اگر فرایند قبلی وسط ETL متوقف شده باشد، وضعیت بازیابی‌شده همان ابتدا ثبت
// می‌شود تا تمام replicaها و درخواست‌های بعدی نتیجه‌ی یکسان ببینند.
persistStatus(refreshStatus);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "بازسازی داده انجام نشد.";
}

export function getTshopRefreshStatus(): TshopRefreshStatus {
  return { ...refreshStatus };
}

function scheduledMetadata() {
  if (!managementDataAvailable()) return undefined;
  const db = managementDb();
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").get()) return undefined;
  const rows = db.prepare("SELECT key,value FROM meta WHERE key IN ('scheduled_generation','scheduled_fingerprint','scheduled_slot')").all() as Array<{ key: string; value: string }>;
  const values = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  return values.scheduled_generation ? {
    generation: values.scheduled_generation, fingerprint: values.scheduled_fingerprint, slot: values.scheduled_slot,
  } : undefined;
}

function activeSourceDir(): string {
  const scheduled = scheduledMetadata();
  return scheduled ? sourceGenerationPath(config.dataDir, scheduled.generation) : config.dataDir;
}

export function listTshopSources(): TshopSourceStatus[] {
  const sourceDir = activeSourceDir();
  return (Object.entries(TSHOP_SOURCE_FILES) as Array<[TshopSourceKey, string]>).map(([key, fileName]) => {
    const registered = sourceSchemaRegistry().get(key);
    const policy = { expectedColumns: key === "pnlSummary" ? registered?.sheets[0]?.columnCount ?? null : ROW_SOURCE_CONTRACTS[key].headers.length, schemaPinned: Boolean(registered) };
    const filePath = path.join(sourceDir, fileName);
    if (!fs.existsSync(filePath)) return { key, fileName, present: false, sizeBytes: null, updatedAt: null, ...policy };
    const stat = fs.statSync(filePath);
    return { key, fileName, present: stat.isFile(), sizeBytes: stat.size, updatedAt: stat.mtime.toISOString(), ...policy };
  });
}

export function missingTshopSources(): TshopSourceStatus[] {
  return listTshopSources().filter((source) => !source.present);
}

function decodeWorkbook(content: unknown): Buffer {
  const buffer = Buffer.isBuffer(content)
    ? content
    : typeof content === "string" && content.trim()
      ? Buffer.from(content, "base64")
      : Buffer.alloc(0);
  if (!buffer.length || buffer.length > MAX_SOURCE_BYTES) throw new Error("حجم فایل Excel باید کمتر از ۲۵ مگابایت باشد.");
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new Error("فایل انتخاب‌شده یک فایل XLSX معتبر نیست.");
  return buffer;
}

export interface TshopSourceUpload {
  source: TshopSourceStatus;
  rollback: () => void;
  generation?: string;
}

let sourceUploadActive = false;
export async function saveTshopSource(key: string, content: unknown): Promise<TshopSourceUpload> {
  if (!Object.hasOwn(TSHOP_SOURCE_FILES, key)) throw new Error("نوع فایل داده معتبر نیست.");
  if (sourceUploadActive || isTshopRefreshRunning()) throw new Error("بارگذاری یا بازسازی دیگری در حال اجراست؛ پس از پایان دوباره تلاش کنید.");
  sourceUploadActive = true;
  try {
    const sourceKey = key as TshopSourceKey;
    const fileName = TSHOP_SOURCE_FILES[sourceKey];
    const buffer = decodeWorkbook(content);
    const previousDirectory = activeSourceDir();
    const previousFile = path.join(previousDirectory, fileName);
    const registry = sourceSchemaRegistry();
    const pinned = registry.get(sourceKey);
    const validation = await validateTshopSourceBuffer(sourceKey, buffer, pinned);
    if (!pinned && fs.existsSync(previousFile)) {
      let previous;
      try { previous = (await validateTshopSourceBuffer(sourceKey, fs.readFileSync(previousFile))).schema; } catch { previous = undefined; }
      compareSourceSchema(validation, previous);
    }

    // Published generations are immutable. Replacing a workbook creates a new
    // generation so rolling back the database also rolls back the source set.
    const generation = managementDataAvailable() ? randomUUID() : undefined;
    const sourceDir = generation ? sourceGenerationPath(config.dataDir, generation) : previousDirectory;
    const target = path.join(sourceDir, fileName);
    const temporary = target + ".uploading";
    fs.mkdirSync(sourceDir, { recursive: true });
    const restore = () => {
      if (generation) fs.rmSync(sourceDir, { recursive: true, force: true });
    };
    try {
      if (generation) {
        for (const other of Object.values(TSHOP_SOURCE_FILES)) {
          const source = path.join(previousDirectory, other);
          if (other !== fileName && fs.existsSync(source)) fs.copyFileSync(source, path.join(sourceDir, other));
        }
      }
      fs.writeFileSync(temporary, buffer);
      registry.pin(sourceKey, validation.schema);
      fs.renameSync(temporary, target);
    } catch (error) {
      restore();
      if (!generation && fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
      throw error;
    }
    const stat = fs.statSync(target);
    return {
      source: { key: sourceKey, fileName, present: true, sizeBytes: stat.size, updatedAt: stat.mtime.toISOString(),
        expectedColumns: validation.schema.sheets[0]?.columnCount ?? null, schemaPinned: true },
      generation,
      rollback: restore,
    };
  } finally { sourceUploadActive = false; }
}

export function isTshopRefreshRunning(): boolean {
  return sourceUploadActive || refreshQueued || activeRefresh !== null || refreshStatus.inProgress || rollbackActive;
}

export function refreshTshopData(options: RefreshOptions): Promise<TshopRefreshResult> {
  if (sourceUploadActive) return Promise.reject(new Error("ابتدا منتظر پایان اعتبارسنجی و بارگذاری فایل جاری بمانید."));
  if (rollbackActive) return Promise.reject(new Error("ابتدا منتظر پایان بازگردانی جاری بمانید."));
  if (activeRefresh) return activeRefresh;

  setRefreshStatus({
    phase: "running",
    trigger: options.source,
    recoveryOptions: options,
    recoveryAttempts: refreshStatus.recoveryAttempts ?? 0,
    inProgress: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    result: null,
  });
  const refreshPromise: Promise<TshopRefreshResult> = (async () => {
    ensureBundledManagementData();
    const active = scheduledMetadata();
    const scheduled = options.source === "scheduled-sync";
    let sourceDir = active ? sourceGenerationPath(config.dataDir, active.generation) : config.dataDir;
    let publication = active;
    let stagedDirectory: string | undefined;
    if (options.sourceKey && options.uploadGeneration) {
      sourceDir = sourceGenerationPath(config.dataDir, options.uploadGeneration);
      stagedDirectory = sourceDir;
      publication = { generation: options.uploadGeneration, fingerprint: active?.fingerprint ?? "", slot: active?.slot ?? "" };
    }
    const datasets = options.sourceKey ? SOURCE_DATASETS[options.sourceKey] : ["all"];
    if (scheduled) {
      if (!config.syncInbox || !config.etlEnabled || !options.scheduledSlot || !process.env.STORAGE_ROOT) {
        throw new Error("مسیر و زمان‌بندی دریافت خودکار پیکربندی نشده‌اند.");
      }
      const batch = await readScheduledExport(config.syncInbox);
      if (active?.fingerprint === batch.fingerprint) {
        const row = managementDb().prepare("SELECT value FROM meta WHERE key='built_at_iso'").get() as { value: string };
        // A restart after publication may have interrupted notifications for this slot.
        const recovered = options.scheduledSlot === active.slot;
        if (recovered) await notifyDataChanged({ source: options.source, datasets, actor: options.actor, dataVersion: row.value });
        return { success: true as const, outputPath: path.join(config.etlOutputDir, "management.db"), backupPath: null,
          builtAt: row.value, counts: {}, dataVersion: row.value, analysisScheduled: recovered, unchanged: true };
      }
      const staged = await stageScheduledExport(batch, config.dataDir, async (key, workbook) => {
        const pinned = sourceSchemaRegistry().get(key);
        const validation = await validateTshopSourceBuffer(key, decodeWorkbook(workbook), pinned);
        if (pinned) return;
        const previous = path.join(sourceDir, TSHOP_SOURCE_FILES[key]);
        if (!fs.existsSync(previous)) return;
        let previousSchema;
        try { previousSchema = (await validateTshopSourceBuffer(key, fs.readFileSync(previous))).schema; }
        catch { return; }
        compareSourceSchema(validation, previousSchema);
      });
      sourceDir = staged.directory;
      stagedDirectory = staged.directory;
      publication = { generation: staged.generation, fingerprint: staged.fingerprint, slot: options.scheduledSlot };
    } else if (!options.sourceKey) {
      const missing = missingTshopSources();
      if (missing.length) {
        throw new Error(`فایل‌های زیر هنوز بارگذاری نشده‌اند: ${missing.map((item) => item.fileName).join("، ")}`);
      }
    }
    const buildArgs = [
      sourceDir,
      config.etlOutputDir,
      prepareManagementDbReplace,
      governanceRepository().activeVisibilityRules(),
      governanceRepository().activeDataOverrides().map((rule) => rule.plan),
    ] as const;
    let result: TshopBuildResult;
    try {
      result = options.sourceKey
        ? await refreshTshopSourceData(buildArgs[0], buildArgs[1], options.sourceKey, buildArgs[2], buildArgs[3], buildArgs[4], publication)
        : await buildTshopData(...buildArgs, publication);
    } catch (error) {
      if (stagedDirectory) await fs.promises.rm(stagedDirectory, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    await notifyDataChanged({
      source: options.source,
      datasets,
      actor: options.actor,
      dataVersion: result.builtAt,
    });
    return { ...result, success: true as const, dataVersion: result.builtAt, analysisScheduled: true as const };
  })()
    .then((result) => {
      setRefreshStatus({
        phase: "completed",
        trigger: options.source,
        inProgress: false,
        startedAt: refreshStatus.startedAt,
        finishedAt: new Date().toISOString(),
        error: null,
        result,
      });
      return result;
    })
    .catch((error: unknown) => {
      setRefreshStatus({
        phase: "failed",
        trigger: options.source,
        inProgress: false,
        startedAt: refreshStatus.startedAt,
        finishedAt: new Date().toISOString(),
        error: errorMessage(error),
        result: null,
      });
      throw error;
    })
    .finally(() => {
      activeRefresh = null;
    });
  activeRefresh = refreshPromise;
  return refreshPromise;
}

export function scheduleTshopRefresh(
  options: RefreshOptions,
  onError?: (error: unknown) => void,
): boolean {
  if (isTshopRefreshRunning()) return false;
  refreshQueued = true;
  setRefreshStatus({
    phase: "queued",
    trigger: options.source,
    recoveryOptions: options,
    recoveryAttempts: 0,
    inProgress: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    result: null,
  });
  setImmediate(() => {
    refreshQueued = false;
    void refreshTshopData(options).catch((error: unknown) => {
      onError?.(error);
      console.error("[data-refresh] background rebuild failed", error);
    });
  });
  return true;
}

export function resumeInterruptedRefresh(): boolean {
  if (!refreshStatus.inProgress || !refreshStatus.recoveryOptions || activeRefresh) return false;
  const options = refreshStatus.recoveryOptions;
  if (options.sourceKey && !(options.sourceKey in TSHOP_SOURCE_FILES)) return false;
  refreshQueued = true;
  setImmediate(() => { refreshQueued = false; void refreshTshopData(options).catch((error) => console.error("[data-refresh] recovery failed", error)); });
  return true;
}

export async function rollbackTshopData(actor: string): Promise<TshopRefreshResult> {
  if (isTshopRefreshRunning()) throw new Error("ابتدا منتظر پایان بروزرسانی جاری بمانید.");
  rollbackActive = true;
  try {
  const current = path.join(config.etlOutputDir, "management.db");
  const backup = path.join(config.etlOutputDir, "management.previous.db");
  if (!fs.existsSync(backup)) throw new Error("نسخه پشتیبان قبلی برای بازگردانی موجود نیست.");
  const temporary = `${current}.rollback`;
  fs.copyFileSync(backup, temporary);
  const builtAt = new Date().toISOString();
  const restored = new Database(temporary);
  try { restored.prepare("INSERT INTO meta(key,value) VALUES ('built_at_iso',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(builtAt); } finally { restored.close(); }
  await prepareManagementDbReplace();
  fs.renameSync(temporary, current);
  await notifyDataChanged({ source: "rollback", datasets: ["all"], actor, dataVersion: builtAt });
  return {
    success: true,
    outputPath: current,
    backupPath: backup,
    builtAt,
    dataVersion: builtAt,
    analysisScheduled: true,
    counts: {},
  };
  } finally { rollbackActive = false; }
}
