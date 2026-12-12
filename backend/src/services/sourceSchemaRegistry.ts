import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { appDataDir } from "../runtimePaths";
import type { TshopSourceKey } from "../scripts/buildTshopData";
import { compareSourceSchema, type SourceSchema } from "./tshopSourceValidation";

export function createSourceSchemaRegistry(db: Database.Database) {
  db.exec("CREATE TABLE IF NOT EXISTS source_schemas(source_key TEXT PRIMARY KEY,schema_json TEXT NOT NULL,registered_at TEXT NOT NULL)");
  const get = (key: TshopSourceKey): SourceSchema | undefined => {
    const row = db.prepare("SELECT schema_json FROM source_schemas WHERE source_key=?").get(key) as { schema_json: string } | undefined;
    if (!row) return undefined;
    try { const schema = JSON.parse(row.schema_json) as SourceSchema; if (!Array.isArray(schema.sheets) || !["rows", "pnl-flat", "pnl-monthly"].includes(schema.format)) throw new Error(); return schema; }
    catch { throw new Error("ساختار مرجع ثبت‌شده قابل خواندن نیست؛ نسخه پشتیبان را بررسی کنید. فایل جایگزین نشد."); }
  };
  return {
    get,
    pin(key: TshopSourceKey, schema: SourceSchema) {
      const previous = get(key);
      compareSourceSchema({ key, schema, detectedRows: 0, sheetNames: [] }, previous);
      db.prepare("INSERT OR IGNORE INTO source_schemas VALUES (?,?,?)").run(key, JSON.stringify(schema), new Date().toISOString());
    },
    unpin(key: TshopSourceKey) { db.prepare("DELETE FROM source_schemas WHERE source_key=?").run(key); },
  };
}
let cached: ReturnType<typeof createSourceSchemaRegistry> | undefined;
export function sourceSchemaRegistry() {
  if (!cached) { fs.mkdirSync(appDataDir, { recursive: true }); const db = new Database(path.join(appDataDir, "source-schemas.db")); db.pragma("journal_mode=WAL"); cached = createSourceSchemaRegistry(db); }
  return cached;
}
