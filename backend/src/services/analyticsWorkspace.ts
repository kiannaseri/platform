import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { appDataDir } from "../runtimePaths";
import type { AnalyticsPresentation } from "../analytics/presentation";
import { executeCalculationRecipe, type CalculationRecipe } from "../analytics/calculationRecipe";
import type { AppRole } from "../security/authorization";
import { scopePresentation, isPnlIntent } from "../security/analyticsAccess";

export interface WorkspaceResult { id: string; question: string; presentation: AnalyticsPresentation; dataVersion: string }
export interface SavedCalculation { id: string; title: string; status: "ready" | "error"; error: string | null; dataVersion: string; presentation: AnalyticsPresentation | null; updatedAt: string }
export interface ManagerAction { id: string; title: string; description: string; status: "open" | "done"; createdAt: string }

export function createAnalyticsWorkspace(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assistant_results(id TEXT NOT NULL,username TEXT NOT NULL,question TEXT NOT NULL,presentation_json TEXT NOT NULL,data_version TEXT NOT NULL,PRIMARY KEY(id,username));
    CREATE TABLE IF NOT EXISTS saved_calculations(id TEXT PRIMARY KEY,username TEXT NOT NULL,title TEXT NOT NULL,recipe_json TEXT NOT NULL,role TEXT NOT NULL,presentation_json TEXT,data_version TEXT NOT NULL,status TEXT NOT NULL,error TEXT,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS manager_actions(id TEXT PRIMARY KEY,username TEXT NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL);
  `);
  const result = (username: string, id: string, role: AppRole): WorkspaceResult | null => {
    const row = db.prepare("SELECT * FROM assistant_results WHERE username=? AND id=?").get(username, id) as { question: string; presentation_json: string; data_version: string } | undefined;
    if (!row || (role !== "owner" && isPnlIntent(row.question))) return null;
    const presentation = scopePresentation(JSON.parse(row.presentation_json), role);
    return presentation ? { id, question: row.question, presentation, dataVersion: row.data_version } : null;
  };
  return {
    result,
    record(username: string, question: string, presentation: AnalyticsPresentation, dataVersion: string) {
      const recipe = presentation.executionRecipe ?? { kind: "semantic" as const, question };
      // A follow-up may explain a recipe; its wording must not replace the executable question.
      const stored = { ...presentation, executionRecipe: { ...recipe } };
      db.prepare(`INSERT INTO assistant_results VALUES (?,?,?,?,?) ON CONFLICT(id,username) DO UPDATE SET question=excluded.question,presentation_json=excluded.presentation_json,data_version=excluded.data_version`)
        .run(presentation.id, username, question, JSON.stringify(stored), dataVersion);
      return stored;
    },
    async save(username: string, resultId: string, title: string, role: AppRole, businessDb: Database.Database, currentVersion?: string) {
      const item = result(username, resultId, role);
      if (!item?.presentation.executionRecipe) throw new Error("ابتدا یک محاسبه معتبر در همین گفتگو انجام دهید.");
      const replayed = await executeCalculationRecipe(item.presentation.executionRecipe, businessDb, role);
      if (!replayed || !replayed.widgets.some((widget) => widget.type === "kpi" || widget.type === "table")) throw new Error("این پاسخ برنامه قابل بازاجرای معتبری ندارد؛ شاخص و فرمول را دقیق‌تر مشخص کنید.");
      const id = crypto.randomUUID();
      const version = currentVersion ?? item.dataVersion;
      this.record(username, item.question, replayed, version);
      db.prepare("INSERT INTO saved_calculations VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, username, title.trim().slice(0, 100) || replayed.title, JSON.stringify(item.presentation.executionRecipe), role, JSON.stringify(replayed), version, "ready", null, new Date().toISOString());
      return { id };
    },
    list(username: string, role: AppRole): SavedCalculation[] {
      const rows = db.prepare("SELECT * FROM saved_calculations WHERE username=? ORDER BY updated_at DESC").all(username) as Array<{ id: string; title: string; recipe_json: string; status: "ready" | "error"; error: string | null; data_version: string; presentation_json: string | null; updated_at: string }>;
      return rows.flatMap((row) => {
        if (role !== "owner" && isPnlIntent(`${row.title} ${row.recipe_json}`)) return [];
        const presentation = row.presentation_json ? scopePresentation(JSON.parse(row.presentation_json), role) : null;
        return [{ id: row.id, title: row.title, status: row.status, error: row.error, dataVersion: row.data_version, presentation, updatedAt: row.updated_at }];
      });
    },
    remove(username: string, id: string) { return db.prepare("DELETE FROM saved_calculations WHERE username=? AND id=?").run(username, id).changes > 0; },
    async refresh(businessDb: Database.Database, dataVersion: string) {
      const rows = db.prepare("SELECT id,username,recipe_json,role FROM saved_calculations").all() as Array<{ id: string; username: string; recipe_json: string; role: AppRole }>;
      for (const row of rows) {
        try {
          const presentation = await executeCalculationRecipe(JSON.parse(row.recipe_json) as CalculationRecipe, businessDb, row.role);
          if (!presentation) throw new Error("با داده جدید محاسبه معتبر نیست؛ تعریف شاخص را بازبینی کنید.");
          this.record(row.username, (JSON.parse(row.recipe_json) as CalculationRecipe).question, presentation, dataVersion);
          db.prepare("UPDATE saved_calculations SET presentation_json=?,data_version=?,status='ready',error=NULL,updated_at=? WHERE id=?").run(JSON.stringify(presentation), dataVersion, new Date().toISOString(), row.id);
        } catch {
          // Stale values must never remain visible as current KPI results.
          db.prepare("UPDATE saved_calculations SET presentation_json=NULL,data_version=?,status='error',error=?,updated_at=? WHERE id=?").run(dataVersion, "محاسبه با داده جدید انجام نشد؛ منبع یا تعریف شاخص را بررسی کنید.", new Date().toISOString(), row.id);
        }
      }
    },
    createAction(username: string, title: string, description: string): ManagerAction {
      const item: ManagerAction = { id: crypto.randomUUID(), title: title.trim().slice(0, 120), description: description.slice(0, 12000), status: "open", createdAt: new Date().toISOString() };
      db.prepare("INSERT INTO manager_actions VALUES (?,?,?,?,?,?)").run(item.id, username, item.title, item.description, item.status, item.createdAt);
      return item;
    },
    actions(username: string, role: AppRole): ManagerAction[] {
      return (db.prepare("SELECT id,title,description,status,created_at AS createdAt FROM manager_actions WHERE username=? ORDER BY created_at DESC LIMIT 100").all(username) as ManagerAction[]).filter((row) => role === "owner" || !isPnlIntent(`${row.title} ${row.description}`));
    },
    completeAction(username: string, id: string) { return db.prepare("UPDATE manager_actions SET status='done' WHERE username=? AND id=?").run(username, id).changes > 0; },
  };
}

let cached: ReturnType<typeof createAnalyticsWorkspace> | null = null;
export function analyticsWorkspace() {
  if (!cached) { fs.mkdirSync(appDataDir, { recursive: true }); const db = new Database(path.join(appDataDir, "analytics-workspace.db")); db.pragma("journal_mode=WAL"); cached = createAnalyticsWorkspace(db); }
  return cached;
}
