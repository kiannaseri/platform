import type Database from "better-sqlite3";
import crypto from "node:crypto";

export interface AgentJob { id: string; agentId: string; dataVersion: string; status: "pending" | "running" | "completed" | "failed"; attempts: number; output: string | null; error: string | null; createdAt: string; completedAt: string | null }

/** Durable single-process queue; interrupted jobs resume, each agent fails independently. */
export function createAgentJobQueue(db: Database.Database, execute: (job: AgentJob) => Promise<string>) {
  db.exec(`CREATE TABLE IF NOT EXISTS specialized_agent_jobs(id TEXT PRIMARY KEY,agent_id TEXT NOT NULL,data_version TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,output TEXT,error TEXT,created_at TEXT NOT NULL,completed_at TEXT)`);
  db.prepare("UPDATE specialized_agent_jobs SET status='pending' WHERE status='running'").run();
  let draining: Promise<void> | null = null;
  const map = (raw: unknown): AgentJob => { const row = raw as Record<string, unknown>; return { id: String(row.id), agentId: String(row.agent_id), dataVersion: String(row.data_version), status: row.status as AgentJob["status"], attempts: Number(row.attempts), output: row.output as string | null, error: row.error as string | null, createdAt: String(row.created_at), completedAt: row.completed_at as string | null }; };
  const drain = () => {
    if (draining) return draining;
    draining = (async () => {
      for (;;) {
        const raw = db.prepare("SELECT * FROM specialized_agent_jobs WHERE status='pending' ORDER BY created_at,rowid LIMIT 1").get();
        if (!raw) break;
        const job = map(raw);
        db.prepare("UPDATE specialized_agent_jobs SET status='running',attempts=attempts+1 WHERE id=?").run(job.id);
        try {
          const output = await execute({ ...job, status: "running", attempts: job.attempts + 1 });
          const boundedOutput = output.length <= 50000 ? output : JSON.stringify({ truncated: true, note: "خروجی کامل از سقف تاریخچه بزرگ‌تر است؛ فقط پیش‌نمایش ذخیره شده است.", preview: output.slice(0, 20000) });
          db.prepare("UPDATE specialized_agent_jobs SET status='completed',output=?,error=NULL,completed_at=? WHERE id=?").run(boundedOutput, new Date().toISOString(), job.id);
        } catch {
          const retry = job.attempts < 1;
          db.prepare("UPDATE specialized_agent_jobs SET status=?,error=?,completed_at=? WHERE id=?").run(retry ? "pending" : "failed", "اجرای این ایجنت کامل نشد؛ منبع و وضعیت آن را بررسی کنید.", retry ? null : new Date().toISOString(), job.id);
        }
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    })().finally(() => { draining = null; });
    return draining;
  };
  return {
    enqueue(agentIds: readonly string[], dataVersion: string, force = false) {
      for (const agentId of agentIds) {
        const exists = db.prepare("SELECT id FROM specialized_agent_jobs WHERE agent_id=? AND data_version=? AND status IN ('pending','running','completed')").get(agentId, dataVersion);
        if (!force && exists) continue;
        db.prepare("INSERT INTO specialized_agent_jobs(id,agent_id,data_version,status,created_at) VALUES (?,?,?,'pending',?)").run(crypto.randomUUID(), agentId, dataVersion, new Date().toISOString());
      }
      void drain();
    },
    drain,
    history(agentId?: string) { return db.prepare(`SELECT * FROM specialized_agent_jobs ${agentId ? "WHERE agent_id=?" : ""} ORDER BY created_at DESC,rowid DESC LIMIT 100`).all(...(agentId ? [agentId] : [])).map(map); },
  };
}
