import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import { config } from "../config";
import { isGenerationBackupName } from "../services/scheduledDataBatch";

/** Offline restore only: validate every file before replacing any live file. */
export function restoreStorageBackup(id: string, backupRoot: string, roots: Record<"sources" | "output" | "app", string>) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error("شناسه نسخه پشتیبان معتبر نیست.");
  const folder = path.resolve(backupRoot, id);
  if (!folder.startsWith(path.resolve(backupRoot) + path.sep)) throw new Error("مسیر نسخه پشتیبان معتبر نیست.");
  if (fs.lstatSync(folder).isSymbolicLink()) throw new Error("پیوند پوشه در نسخه پشتیبان مجاز نیست.");
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8")) as { files: Array<{ group: "sources" | "output" | "app"; name: string; sha256: string }> };
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error("نسخه پشتیبان خالی یا ناقص است.");
  const staged = manifest.files.map((file) => {
    const generationFile = file.group === "sources" && isGenerationBackupName(file.name);
    if (!Object.hasOwn(roots, file.group) || (!generationFile && (path.basename(file.name) !== file.name || !/\.(db|xlsx)$/.test(file.name)))) {
      throw new Error("فایل نسخه پشتیبان معتبر نیست.");
    }
    const groupFolder = path.join(folder, file.group);
    const source = path.join(groupFolder, file.name);
    for (let parent = path.dirname(source); parent !== folder; parent = path.dirname(parent)) {
      if (fs.lstatSync(parent).isSymbolicLink()) throw new Error("پیوند پوشه در نسخه پشتیبان مجاز نیست.");
    }
    if (fs.lstatSync(source).isSymbolicLink()) throw new Error("پیوند فایل در نسخه پشتیبان مجاز نیست.");
    if (crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex") !== file.sha256) throw new Error("کنترل صحت فایل نسخه پشتیبان ناموفق بود.");
    if (file.name.endsWith(".db")) {
      const db = new Database(source, { readonly: true }); try { if (db.pragma("quick_check", { simple: true }) !== "ok") throw new Error("دیتابیس پشتیبان سالم نیست."); } finally { db.close(); }
    }
    const target = path.resolve(roots[file.group], file.name); fs.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.restore-stage`; fs.copyFileSync(source, temporary); return { target, temporary };
  });
  for (const file of staged) {
    // Keep the previous database and its WAL together for recovery. The service
    // must be stopped; a running process could recreate sidecars during restore.
    for (const suffix of ["", "-wal", "-shm"]) if (fs.existsSync(file.target + suffix)) fs.renameSync(file.target + suffix, file.target + suffix + ".before-restore");
    fs.renameSync(file.temporary, file.target);
  }
  return { restored: staged.length };
}

if (require.main === module) {
  if (!process.argv.includes("--confirm-service-stopped")) throw new Error("ابتدا سرویس را متوقف کنید، سپس --confirm-service-stopped را وارد کنید.");
  const index = process.argv.indexOf("--backup"); const id = process.argv[index + 1];
  if (index < 0 || !id) throw new Error("شناسه نسخه پشتیبان را با --backup مشخص کنید.");
  const root = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(config.appDataDir, "backups");
  console.log(restoreStorageBackup(id, root, { sources: config.dataDir, output: config.etlOutputDir, app: config.appDataDir }));
}
