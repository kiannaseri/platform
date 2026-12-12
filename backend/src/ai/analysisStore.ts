import type Database from "better-sqlite3";
import crypto from "node:crypto";
import { importDb } from "../data-import/importDb";
import type { AnalysisMode, AnalysisRun, AutomatedAnalysisBundle, DataChangeEvent } from "./analysisTypes";

interface AnalysisRunRow {
  id: string;
  status: AnalysisRun["status"];
  source: AnalysisRun["source"];
  datasets_json: string;
  actor: string;
  data_version: string | null;
  mode: AnalysisMode | null;
  overview_json: string | null;
  reports_json: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface AnalysisRunRepository {
  createPending(event: DataChangeEvent, options?: { id?: string; createdAt?: string }): AnalysisRun;
  markRunning(id: string, startedAt: string): AnalysisRun;
  complete(id: string, bundle: AutomatedAnalysisBundle, mode: AnalysisMode, completedAt: string): AnalysisRun;
  fail(id: string, error: string, completedAt: string): AnalysisRun;
  get(id: string): AnalysisRun | null;
  latest(): AnalysisRun | null;
  latestCompleted(): AnalysisRun | null;
  list(limit?: number): AnalysisRun[];
  interrupted(): AnalysisRun[];
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function toAnalysisRun(row: AnalysisRunRow): AnalysisRun {
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    datasets: parseJson<string[]>(row.datasets_json, []),
    actor: row.actor,
    dataVersion: row.data_version,
    mode: row.mode,
    overview: parseJson(row.overview_json, null),
    reports: parseJson(row.reports_json, []),
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

export function createAnalysisRunRepository(db: Database.Database): AnalysisRunRepository {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automated_analysis_runs (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      source TEXT NOT NULL,
      datasets_json TEXT NOT NULL,
      actor TEXT NOT NULL,
      data_version TEXT,
      mode TEXT,
      overview_json TEXT,
      reports_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_automated_analysis_created
      ON automated_analysis_runs(created_at DESC);
  `);
  const columns = db.prepare("PRAGMA table_info(automated_analysis_runs)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "data_version")) {
    db.exec("ALTER TABLE automated_analysis_runs ADD COLUMN data_version TEXT");
  }

  const get = (id: string): AnalysisRun | null => {
    const row = db.prepare("SELECT * FROM automated_analysis_runs WHERE id = ?").get(id) as AnalysisRunRow | undefined;
    return row ? toAnalysisRun(row) : null;
  };

  return {
    createPending(event, options = {}) {
      const id = options.id ?? crypto.randomUUID();
      const createdAt = options.createdAt ?? new Date().toISOString();
      db.prepare(`INSERT INTO automated_analysis_runs
        (id, status, source, datasets_json, actor, data_version, created_at)
        VALUES (?, 'pending', ?, ?, ?, ?, ?)`)
        .run(id, event.source, JSON.stringify([...new Set(event.datasets)]), event.actor, event.dataVersion ?? null, createdAt);
      return get(id)!;
    },
    markRunning(id, startedAt) {
      db.prepare("UPDATE automated_analysis_runs SET status = 'running', started_at = ? WHERE id = ?").run(startedAt, id);
      return get(id)!;
    },
    complete(id, bundle, mode, completedAt) {
      db.prepare(`UPDATE automated_analysis_runs
        SET status = 'completed', mode = ?, overview_json = ?, reports_json = ?, error = NULL, completed_at = ?
        WHERE id = ?`)
        .run(mode, JSON.stringify(bundle.overview), JSON.stringify(bundle.reports), completedAt, id);
      return get(id)!;
    },
    fail(id, error, completedAt) {
      db.prepare("UPDATE automated_analysis_runs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?")
        .run(error, completedAt, id);
      return get(id)!;
    },
    get,
    latest() {
      const row = db.prepare("SELECT * FROM automated_analysis_runs ORDER BY created_at DESC LIMIT 1").get() as AnalysisRunRow | undefined;
      return row ? toAnalysisRun(row) : null;
    },
    latestCompleted() {
      const row = db.prepare("SELECT * FROM automated_analysis_runs WHERE status = 'completed' ORDER BY completed_at DESC LIMIT 1").get() as AnalysisRunRow | undefined;
      return row ? toAnalysisRun(row) : null;
    },
    list(limit = 20) {
      const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
      return (db.prepare("SELECT * FROM automated_analysis_runs ORDER BY created_at DESC LIMIT ?").all(safeLimit) as AnalysisRunRow[]).map(toAnalysisRun);
    },
    interrupted() {
      return (db.prepare("SELECT * FROM automated_analysis_runs WHERE status IN ('pending','running') ORDER BY created_at").all() as AnalysisRunRow[]).map(toAnalysisRun);
    },
  };
}

let cachedRepository: AnalysisRunRepository | null = null;
export function analysisRunRepository(): AnalysisRunRepository {
  if (!cachedRepository) cachedRepository = createAnalysisRunRepository(importDb());
  return cachedRepository;
}
