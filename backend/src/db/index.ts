import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { setTimeout as delay } from "node:timers/promises";
import { createDecipheriv } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { config } from "../config";

interface CachedDb {
  db: Database.Database;
  mtimeMs: number;
  readers: number;
  retired: boolean;
}

const cache = new Map<string, CachedDb>();
let managementReaders = 0;

export const managementDbPath = () => path.join(config.etlOutputDir, "management.db");
export const managementDataAvailable = () => fs.existsSync(managementDbPath());

export function ensureBundledManagementData(): boolean {
  const destination = managementDbPath();
  if (fs.existsSync(destination)) return false;
  const seedPath = path.resolve(__dirname, "..", "..", "seed", "management.db.gz.enc");
  if (!fs.existsSync(seedPath)) return false;
  const encodedKey = process.env.DATA_SEED_KEY;
  if (!encodedKey) return false;
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error("DATA_SEED_KEY must be a base64-encoded 32-byte key");
  const payload = fs.readFileSync(seedPath);
  if (payload.length < 29) throw new Error("Encrypted management seed is invalid");
  const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
  decipher.setAuthTag(payload.subarray(12, 28));
  const compressed = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]);
  fs.mkdirSync(config.etlOutputDir, { recursive: true });
  const temporary = `${destination}.seed`;
  fs.writeFileSync(temporary, gunzipSync(compressed), { flag: "w" });
  fs.renameSync(temporary, destination);
  return true;
}

export function invalidateDb(fileName: string): void {
  const cached = cache.get(fileName);
  if (cached) retire(cached);
  cache.delete(fileName);
}
function retire(cached: CachedDb) {
  cached.retired = true;
  if (cached.readers === 0 && cached.db.open) cached.db.close();
}
/** Hold one immutable-file generation through provider awaits; release in finally. */
export function acquireDbLease(fileName = "management.db") {
  const db = getDb(fileName);
  const entry = cache.get(fileName)!;
  entry.readers++;
  if (fileName === "management.db") managementReaders++;
  let released = false;
  return { db, release() {
    if (released) return;
    released = true;
    if (fileName === "management.db") managementReaders--;
    entry.readers--;
    if (entry.retired) retire(entry);
  } };
}

export async function prepareManagementDbReplace(): Promise<void> {
  if (process.platform === "win32") {
    // Windows can deny replacing a SQLite file while an asynchronous report holds it open.
    const deadline = Date.now() + 60_000;
    while (managementReaders > 0) {
      if (Date.now() >= deadline) throw new Error("انتشار داده منتظر گزارش در حال اجرا ماند؛ دوباره تلاش کنید.");
      await delay(100);
    }
  }
  invalidateDb("management.db");
}

// روی هاست، بعد از هر آپدیت دیتا، فایل‌های etl/output/*.db از راه دور جایگزین
// می‌شوند (معمولاً با rename، نه ویرایش درجا) — کانکشن کش‌شده‌ی قدیمی همچنان به
// همان inode حذف‌شده می‌چسبد و دیتای بیات نشان می‌دهد. با چک mtime قبل از هر
// استفاده، جایگزینی فایل را تشخیص می‌دهیم و کانکشن را تازه می‌کنیم — بدون نیاز
// به ری‌استارت دستی اپ بعد از هر آپلود.
export function getDb(fileName: string): Database.Database {
  const filePath = path.join(config.etlOutputDir, fileName);
  const mtimeMs = fs.statSync(filePath).mtimeMs;
  const cached = cache.get(fileName);
  if (cached && cached.mtimeMs === mtimeMs) {
    return cached.db;
  }
  if (cached) retire(cached);
  const db = new Database(filePath, { readonly: true, fileMustExist: true });
  cache.set(fileName, { db, mtimeMs, readers: 0, retired: false });
  return db;
}

export const salesDb = () => getDb("sales.db");
export const receivablesDb = () => getDb("receivables.db");
export const pnlDb = () => getDb("pnl.db");
export const hrDb = () => getDb("hr.db");
export const targetsDb = () => getDb("targets.db");
export const inventoryDb = () => getDb("inventory.db");
export const financeDb = () => getDb("finance.db");
export const managementDb = () => getDb("management.db");
