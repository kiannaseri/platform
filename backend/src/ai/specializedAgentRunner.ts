import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { appDataDir } from "../runtimePaths";
import { acquireDbLease } from "../db";
import { AGENT_REGISTRY } from "./agentRegistry";
import { agentOperationsRepository } from "./agentOperations";
import { createAgentJobQueue } from "./agentJobQueue";
import { readDataVersion } from "./analysisBootstrap";
import { executeOperationalReport } from "../analytics/operationalReport";
import { tryBuildForecastAnalysis } from "../analytics/forecastQuestionAgent";
import { governanceRepository } from "../governance/governanceRepository";
import { gatherDataHealthReport } from "../analytics/dataHealthSource";
import { analyticsWorkspace } from "../services/analyticsWorkspace";
import { config } from "../config";

const PROMPTS: Record<string, string> = {
  "sales-agent": "فروش ریالی و فروش تعدادی به تفکیک مرکز فروش", "customer-agent": "وضعیت مشتریان هورکا", "receivables-agent": "مانده مطالبات و نرخ وصول", "targets-agent": "تحقق تارگت ویزیتورها",
  "pnl-agent": "سود ویژه به تفکیک محصول", "forecast-agent": "پیش بینی فروش ماه آینده", "formula-agent": "نسبت سود ویژه به فروش خالص به تفکیک محصول",
  "alert-agent": "هشدارهای فروش و مطالبات", "executive-advisor-agent": "وضعیت کلی فروش و مطالبات", "data-navigator-agent": "فروش ریالی", "diagnostic-agent": "مقایسه فروش ویزیتورها در ماه قبل", "decision-agent": "پیش بینی فروش ماه آینده", "opportunity-agent": "تحلیل سبد خرید", "reporting-agent": "گزارش فروش", "briefing-agent": "فروش ریالی و فروش تعدادی", "visualization-agent": "نمودار فروش به تفکیک مرکز فروش",
};
const SECTION_PROMPTS: Record<string, string[]> = {
  "customer-agent": ["وضعیت مشتریان هورکا", "مشتری جدید هورکا و نرخ جذب", "گزارش باشگاه مشتریان و رده وفاداری", "تحلیل سبد خرید"],
  "sales-agent": ["فروش ریالی و فروش تعدادی به تفکیک مرکز فروش", "گزارش ایکامرس"],
  "targets-agent": [
    "تحقق تارگت ویزیتورها", "تحقق تارگت صندوق دار", "تحقق تارگت فروشگاه", "تحقق تارگت ایکامرس",
    "کارنامه امتیاز ویزیتور هورکا", "کارنامه امتیاز صندوق دار", "کارنامه امتیاز شعب", "کارنامه امتیاز ایکامرس",
  ],
  "pnl-agent": ["سود و زیان کلی", "سود ویژه به تفکیک محصول", "سود ویژه به تفکیک بازاریاب", "سود ویژه به تفکیک مشتری", "سود ویژه به تفکیک مرکز فروش"],
};
export function reportPromptsForAgent(id: string): string[] { return SECTION_PROMPTS[id] ?? (PROMPTS[id] ? [PROMPTS[id]] : []); }
let cached: ReturnType<typeof createAgentJobQueue> | null = null;
export function specializedAgentRunner() {
  if (cached) return cached;
  fs.mkdirSync(appDataDir, { recursive: true });
  const jobsDb = new Database(path.join(appDataDir, "agent-jobs.db")); jobsDb.pragma("journal_mode=WAL");
  cached = createAgentJobQueue(jobsDb, async (job) => {
    const operations = agentOperationsRepository();
    if (!operations.isEnabled(job.agentId)) return JSON.stringify({ skipped: true, reason: "ایجنت غیرفعال است" });
    const lease = acquireDbLease(); const db = lease.db; const version = readDataVersion(db);
    if (version !== job.dataVersion) { lease.release(); return JSON.stringify({ skipped: true, reason: "نسخه قدیمی با داده جدید جایگزین شده است", dataVersion: version }); }
    operations.markRunning([job.agentId], `نسخه ${job.dataVersion}`);
    try {
      let output: unknown;
      const prompts = reportPromptsForAgent(job.agentId);
      if (prompts.length) {
        const sections = prompts.map(prompt => {
          try {
            const result = job.agentId === "forecast-agent" || job.agentId === "decision-agent"
              ? tryBuildForecastAnalysis(prompt, db, { externalContext: governanceRepository().freshExternalContext() })
              : executeOperationalReport(prompt, db, "owner");
            return { question: prompt, presentation: result?.presentation ?? null, available: Boolean(result) };
          } catch { return { question: prompt, presentation: null, available: false }; }
        });
        output = { sections, complete: sections.every(item => item.available) };
        if (sections.some(item => !item.available)) {
          operations.markUnavailable([job.agentId], `منبع کافی برای ${sections.filter(item => !item.available).map(item => item.question).join("، ")} موجود نیست؛ بخش‌های معتبر جداگانه ثبت شدند.`);
          return JSON.stringify({ dataVersion: version, output });
        }
      } else if (job.agentId === "quality-agent" || job.agentId === "verifier-agent") output = gatherDataHealthReport();
      else if (job.agentId === "memory-agent" || job.agentId === "governance-agent") output = { approvedMemory: governanceRepository().approvedMemory(), visibilityRules: governanceRepository().activeVisibilityRules().length };
      else if (job.agentId === "external-intelligence-agent") output = { contexts: governanceRepository().freshExternalContext() };
      else if (job.agentId === "comment-agent") output = { tasks: operations.listCommentTasks(30).map((task) => ({ id: task.id, status: task.status })) };
      else if (job.agentId === "action-agent") output = { actions: analyticsWorkspace().actions(config.users.find((user) => user.role === "owner")!.username, "owner").map((action) => ({ id: action.id, status: action.status })) };
      else if (job.agentId === "system-agent") output = { dataVersion: version, integrity: db.pragma("quick_check", { simple: true }), availableTables: db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() };
      else {
        // A registered descriptor is not evidence that an inventory/HR source exists.
        const descriptor = AGENT_REGISTRY.find((agent) => agent.id === job.agentId);
        const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name));
        if (!descriptor?.sourceTables.every((table) => tables.has(table))) {
          operations.markUnavailable([job.agentId], "منبع اختصاصی این ایجنت بارگذاری نشده است");
          return JSON.stringify({ dataVersion: version, unavailable: true, reason: "منبع اختصاصی بارگذاری نشده است" });
        }
        output = { sourceCounts: descriptor.sourceTables.map((table) => ({ table, count: (db.prepare(`SELECT COUNT(*) AS value FROM ${table}`).get() as { value: number }).value })) };
      }
      operations.markCompleted([job.agentId], `تحلیل مستقل برای نسخه ${version} کامل شد`);
      return JSON.stringify({ dataVersion: version, output });
    } catch (error) { operations.markFailed([job.agentId], "تحلیل مستقل کامل نشد؛ منبع این ایجنت را بررسی کنید."); throw error; }
    finally { lease.release(); }
  });
  return cached;
}
