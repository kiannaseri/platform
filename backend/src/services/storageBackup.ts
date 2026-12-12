import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "../config";
import crypto from "node:crypto";
import { acquireDbLease } from "../db";
import { sourceGenerationPath } from "./scheduledDataBatch";
import { TSHOP_SOURCE_FILES } from "../scripts/buildTshopData";

const backupRoot = () => process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(config.appDataDir, "backups");
let running: Promise<{ id: string; files: number }> | null = null;

export function storageStatus() {
  const ephemeral = [config.dataDir, config.etlOutputDir, config.appDataDir].some((directory) => /^\/tmp(?:\/|$)/.test(directory.replaceAll("\\", "/")));
  return { persistenceConfigured: Boolean(process.env.STORAGE_ROOT) && !ephemeral, ephemeral, backupCount: fs.existsSync(backupRoot()) ? fs.readdirSync(backupRoot()).filter((name) => fs.existsSync(path.join(backupRoot(), name, "manifest.json"))).length : 0 };
}

export function createStorageBackup(dataVersion: string) {
  if (running) return running;
  running = (async () => {
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
    const target = path.join(backupRoot(), id); fs.mkdirSync(target, { recursive: true });
    const files: Array<{ group: string; name: string; sha256: string }> = [];
    const generations = new Set<string>();
    async function record(group: string, name: string, destination: string) {
      const hash = crypto.createHash("sha256");
      for await (const chunk of fs.createReadStream(destination)) hash.update(chunk);
      files.push({ group, name, sha256: hash.digest("hex") });
    }
    for (const [group, root] of [["output", config.etlOutputDir], ["sources", config.dataDir], ["app", config.appDataDir]]) {
      if (!fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(db|xlsx)$/.test(entry.name)) continue;
        const folder = path.join(target, group); fs.mkdirSync(folder, { recursive: true });
        const destination = path.join(folder, entry.name); const source = path.join(root, entry.name);
        if (entry.name.endsWith(".db")) {
          if (group === "output" && entry.name === "management.db") {
            const lease = acquireDbLease();
            try { await lease.db.backup(destination); } finally { lease.release(); }
          } else {
            const db = new Database(source, { readonly: true, fileMustExist: true });
            try { await db.backup(destination); } finally { db.close(); }
          }
          const copy = new Database(destination, { readonly: true });
          try {
            if (copy.pragma("quick_check", { simple: true }) !== "ok") throw new Error("نسخه پشتیبان معتبر نیست");
            if (group === "output" && ["management.db", "management.previous.db"].includes(entry.name)
                && copy.prepare("SELECT 1 FROM sqlite_master WHERE name='meta' AND type='table'").get()) {
              const row = copy.prepare("SELECT value FROM meta WHERE key='scheduled_generation'").get() as { value?: string } | undefined;
              if (row?.value) generations.add(row.value);
            }
          } finally { copy.close(); }
        } else fs.copyFileSync(source, destination);
        await record(group, entry.name, destination);
      }
    }
    for (const generation of generations) {
      const from = sourceGenerationPath(config.dataDir, generation);
      const to = sourceGenerationPath(path.join(target, "sources"), generation);
      fs.mkdirSync(to, { recursive: true });
      for (const name of Object.values(TSHOP_SOURCE_FILES)) {
        const destination = path.join(to, name);
        fs.copyFileSync(path.join(from, name), destination);
        await record("sources", `.generations/${generation}/${name}`, destination);
      }
    }
    fs.writeFileSync(path.join(target, "manifest.json"), JSON.stringify({ id, dataVersion, createdAt: new Date().toISOString(), files }, null, 2));
    return { id, files: files.length };
  })().finally(() => { running = null; });
  return running;
}
