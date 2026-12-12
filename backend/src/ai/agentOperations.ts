import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { appDataDir } from "../runtimePaths";
import { AGENT_REGISTRY, type SpecializedAgentDescriptor } from "./agentRegistry";
import { CALCULATION_RECIPE_KINDS, type CalculationRecipe } from "../analytics/calculationRecipe";

export type AgentRuntimeStatus = "idle" | "running" | "ready" | "error" | "disabled" | "unavailable";

export interface AgentRuntimeView extends SpecializedAgentDescriptor {
  enabled: boolean;
  autoRun: boolean;
  status: AgentRuntimeStatus;
  lastRunAt: string | null;
  lastMessage: string | null;
  runCount: number;
  errorCount: number;
  learnedCount: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface LearnedAgentAnswer {
  id: number;
  question: string;
  answer: string;
  agentId: string;
  dataVersion: string;
  confidence: number;
  recipe?: CalculationRecipe;
}

export interface AgentCommentTask {
  id: number;
  commentId: number;
  targetType: string;
  targetId: string;
  agentId: string;
  status: "running" | "completed" | "failed";
  reply: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface RuntimeRow {
  agent_id: string; enabled: number; auto_run: number; status: AgentRuntimeStatus;
  last_run_at: string | null; last_message: string | null; run_count: number;
  error_count: number; learned_count: number; updated_by: string | null; updated_at: string | null;
}

interface LearningRow {
  id: number; question: string; answer: string; agent_id: string;
  data_version: string; confidence: number; fingerprint: string;
  recipe_json?: string | null;
  actor: string;
}

interface CommentTaskRow {
  id: number; comment_id: number; target_type: string; target_id: string; agent_id: string;
  status: "running" | "completed" | "failed"; reply: string | null; created_at: string; completed_at: string | null;
}

export interface AgentOperationsRepository {
  list(): AgentRuntimeView[];
  get(agentId: string): AgentRuntimeView | null;
  update(agentId: string, patch: { enabled?: boolean; autoRun?: boolean }, actor: string): AgentRuntimeView | null;
  isEnabled(agentId: string): boolean;
  activeAutoRunIds(): string[];
  markRunning(agentIds: readonly string[], trigger: string): void;
  markCompleted(agentIds: readonly string[], message: string): void;
  markFailed(agentIds: readonly string[], safeMessage: string): void;
  markUnavailable(agentIds: readonly string[], reason: string): void;
  learn(input: { question: string; answer: string; agentId: string; dataVersion: string; evidenceBacked: boolean; actor: string; confidence?: number; recipe?: CalculationRecipe }): boolean;
  recall(question: string, dataVersion: string, allowedAgentIds: readonly string[], context?: { actor: string; scope?: unknown }): LearnedAgentAnswer | null;
  createCommentTask(input: { commentId: number; targetType: string; targetId: string; agentId: string }): AgentCommentTask;
  completeCommentTask(id: number, reply: string): AgentCommentTask | null;
  failCommentTask(id: number, safeMessage: string): AgentCommentTask | null;
  listCommentTasks(limit?: number): AgentCommentTask[];
}

const STOP_WORDS = new Set(["است", "هست", "هستند", "بود", "بودند"]);

function normalize(value: string): string {
  return value.replace(/[ي]/g, "ی").replace(/[ك]/g, "ک").replace(/[\u200c\u200f\u202a-\u202e]/g, " ")
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^\p{L}\p{N}+\-*/%^=<>!().,:]+/gu, " ").replace(/([+\-*/%^=<>!().,:])/g, " $1 ").replace(/\s+/g, " ").trim().toLowerCase();
}

function scopeSignature(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : v;
  return JSON.stringify(canonical(value ?? null));
}

function similarity(a: string, b: string): number {
  // A set loses order and one-character numbers: different limits/ratios must
  // never reuse the same program. Conservative misses fall back to planning.
  const signature = (value: string) => normalize(value).split(" ").filter(token => token && !STOP_WORDS.has(token)).join(" ");
  const left = signature(a), right = signature(b);
  return left && left === right ? 1 : 0;
}

function parseRecipe(raw: string | null | undefined): CalculationRecipe | null {
  try {
    const recipe = JSON.parse(raw ?? "null");
    return recipe && CALCULATION_RECIPE_KINDS.includes(recipe.kind)
      && typeof recipe.question === "string" && recipe.question.trim() ? recipe : null;
  } catch { return null; }
}

function mapTask(row: CommentTaskRow): AgentCommentTask {
  return { id: row.id, commentId: row.comment_id, targetType: row.target_type, targetId: row.target_id, agentId: row.agent_id, status: row.status, reply: row.reply, createdAt: row.created_at, completedAt: row.completed_at };
}

function initialize(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_runtime_state (
      agent_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, auto_run INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'idle', last_run_at TEXT, last_message TEXT,
      run_count INTEGER NOT NULL DEFAULT 0, error_count INTEGER NOT NULL DEFAULT 0,
      learned_count INTEGER NOT NULL DEFAULT 0, updated_by TEXT, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_learning_examples (
      id INTEGER PRIMARY KEY AUTOINCREMENT, fingerprint TEXT NOT NULL, question TEXT NOT NULL,
      answer TEXT NOT NULL, agent_id TEXT NOT NULL, data_version TEXT NOT NULL,
      confidence REAL NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT,
      UNIQUE(fingerprint, agent_id, data_version)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_learning_version ON agent_learning_examples(data_version, agent_id);
    CREATE TABLE IF NOT EXISTS agent_comment_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, comment_id INTEGER NOT NULL, target_type TEXT NOT NULL,
      target_id TEXT NOT NULL, agent_id TEXT NOT NULL, status TEXT NOT NULL,
      reply TEXT, created_at TEXT NOT NULL, completed_at TEXT
    );
  `);
  const columns = db.prepare("PRAGMA table_info(agent_learning_examples)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "recipe_json")) db.exec("ALTER TABLE agent_learning_examples ADD COLUMN recipe_json TEXT");
}

export function createAgentOperationsRepository(db: Database.Database): AgentOperationsRepository {
  initialize(db);
  const runtimeRow = (agentId: string) => db.prepare("SELECT * FROM agent_runtime_state WHERE agent_id=?").get(agentId) as RuntimeRow | undefined;
  const ensure = (agentId: string) => db.prepare("INSERT OR IGNORE INTO agent_runtime_state(agent_id) VALUES (?)").run(agentId);
  const view = (descriptor: SpecializedAgentDescriptor): AgentRuntimeView => {
    ensure(descriptor.id);
    const row = runtimeRow(descriptor.id)!;
    const enabled = row.enabled === 1;
    return { ...descriptor, enabled, autoRun: row.auto_run === 1, status: enabled ? row.status : "disabled", lastRunAt: row.last_run_at, lastMessage: row.last_message, runCount: row.run_count, errorCount: row.error_count, learnedCount: row.learned_count, updatedBy: row.updated_by, updatedAt: row.updated_at };
  };
  const taskById = (id: number) => {
    const row = db.prepare("SELECT * FROM agent_comment_tasks WHERE id=?").get(id) as CommentTaskRow | undefined;
    return row ? mapTask(row) : null;
  };

  return {
    list: () => AGENT_REGISTRY.map(view),
    get: (agentId) => {
      const descriptor = AGENT_REGISTRY.find((agent) => agent.id === agentId);
      return descriptor ? view(descriptor) : null;
    },
    update(agentId, patch, actor) {
      if (!AGENT_REGISTRY.some((agent) => agent.id === agentId)) return null;
      ensure(agentId);
      const current = runtimeRow(agentId)!;
      const enabled = patch.enabled ?? current.enabled === 1;
      const autoRun = patch.autoRun ?? current.auto_run === 1;
      db.prepare("UPDATE agent_runtime_state SET enabled=?,auto_run=?,status=?,updated_by=?,updated_at=? WHERE agent_id=?")
        .run(enabled ? 1 : 0, autoRun ? 1 : 0, enabled ? (current.status === "disabled" ? "idle" : current.status) : "disabled", actor, new Date().toISOString(), agentId);
      return this.get(agentId);
    },
    isEnabled(agentId) { return this.get(agentId)?.enabled === true; },
    activeAutoRunIds() { return this.list().filter((agent) => agent.enabled && agent.autoRun).map((agent) => agent.id); },
    markRunning(agentIds, trigger) {
      const now = new Date().toISOString();
      for (const id of agentIds) {
        ensure(id);
        db.prepare("UPDATE agent_runtime_state SET status='running',last_run_at=?,last_message=? WHERE agent_id=? AND enabled=1").run(now, trigger.slice(0, 500), id);
      }
    },
    markCompleted(agentIds, message) {
      const now = new Date().toISOString();
      for (const id of agentIds) db.prepare("UPDATE agent_runtime_state SET status='ready',last_run_at=?,last_message=?,run_count=run_count+1 WHERE agent_id=? AND enabled=1").run(now, message.slice(0, 500), id);
    },
    markFailed(agentIds, safeMessage) {
      const now = new Date().toISOString();
      for (const id of agentIds) db.prepare("UPDATE agent_runtime_state SET status='error',last_run_at=?,last_message=?,error_count=error_count+1 WHERE agent_id=? AND enabled=1").run(now, safeMessage.slice(0, 500), id);
    },
    markUnavailable(agentIds, reason) {
      for (const id of agentIds) { ensure(id); db.prepare("UPDATE agent_runtime_state SET status='unavailable',last_message=? WHERE agent_id=? AND enabled=1").run(reason.slice(0, 500), id); }
    },
    learn(input) {
      if (!input.evidenceBacked || !input.recipe || !CALCULATION_RECIPE_KINDS.includes(input.recipe.kind) || !this.isEnabled(input.agentId) || !input.dataVersion.trim()) return false;
      if (!normalize(input.question) || !parseRecipe(JSON.stringify(input.recipe)) || !Number.isFinite(input.confidence ?? 0.9) || (input.confidence ?? 0.9) < 0 || (input.confidence ?? 0.9) > 1) return false;
      const fingerprint = JSON.stringify([input.actor, normalize(input.question), scopeSignature(input.recipe.scope)]);
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO agent_learning_examples(fingerprint,question,answer,agent_id,data_version,confidence,actor,created_at,recipe_json)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(fingerprint,agent_id,data_version) DO UPDATE SET question=excluded.question,answer=excluded.answer,confidence=excluded.confidence,actor=excluded.actor,created_at=excluded.created_at,recipe_json=excluded.recipe_json`)
        .run(fingerprint, input.question.slice(0, 2000), "", input.agentId, input.dataVersion, input.confidence ?? 0.9, input.actor, now, JSON.stringify(input.recipe));
      db.prepare("UPDATE agent_runtime_state SET learned_count=(SELECT COUNT(*) FROM agent_learning_examples WHERE agent_id=? AND recipe_json IS NOT NULL) WHERE agent_id=?").run(input.agentId, input.agentId);
      return true;
    },
    recall(question, dataVersion, allowedAgentIds, context) {
      if (!dataVersion || !allowedAgentIds.length || !context?.actor) return null;
      const enabledIds = [...new Set(allowedAgentIds)].filter(id => this.isEnabled(id));
      if (!enabledIds.length) return null;
      const placeholders = enabledIds.map(() => "?").join(",");
      const rows = db.prepare(`SELECT * FROM agent_learning_examples WHERE recipe_json IS NOT NULL AND actor=? AND agent_id IN (${placeholders}) ORDER BY id DESC LIMIT 200`).all(context.actor, ...enabledIds) as LearningRow[];
      let best: { row: LearningRow; score: number } | null = null;
      for (const row of rows) {
        const recipe = parseRecipe(row.recipe_json);
        if (!recipe || scopeSignature(recipe.scope) !== scopeSignature(context.scope) || !Number.isFinite(row.confidence) || row.confidence < 0 || row.confidence > 1) continue;
        // Quarantine legacy collisions whose stored label and program disagree.
        const operators = (text: string) => normalize(text).match(/[+\-*/%^=<>!()]/g)?.join("") ?? "";
        if (operators(row.question) !== operators(recipe.question)) continue;
        const score = similarity(question, row.question);
        // A reusable program must match every semantic token; similar wording with
        // another month/person is not permission to replay a different query.
        const threshold = row.recipe_json ? 1 : 0.72;
        if (score >= threshold && (!best || score > best.score)) best = { row, score };
      }
      if (!best) return null;
      db.prepare("UPDATE agent_learning_examples SET last_used_at=? WHERE id=?").run(new Date().toISOString(), best.row.id);
      return { id: best.row.id, question: best.row.question, answer: "", agentId: best.row.agent_id, dataVersion: best.row.data_version, confidence: Math.min(best.row.confidence, best.score), recipe: parseRecipe(best.row.recipe_json)! };
    },
    createCommentTask(input) {
      const info = db.prepare("INSERT INTO agent_comment_tasks(comment_id,target_type,target_id,agent_id,status,created_at) VALUES (?,?,?,?, 'running', ?)")
        .run(input.commentId, input.targetType, input.targetId, input.agentId, new Date().toISOString());
      return taskById(Number(info.lastInsertRowid))!;
    },
    completeCommentTask(id, reply) {
      db.prepare("UPDATE agent_comment_tasks SET status='completed',reply=?,completed_at=? WHERE id=?").run(reply.slice(0, 12000), new Date().toISOString(), id);
      return taskById(id);
    },
    failCommentTask(id, safeMessage) {
      db.prepare("UPDATE agent_comment_tasks SET status='failed',reply=?,completed_at=? WHERE id=?").run(safeMessage.slice(0, 500), new Date().toISOString(), id);
      return taskById(id);
    },
    listCommentTasks(limit = 50) {
      return (db.prepare("SELECT * FROM agent_comment_tasks ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.min(limit, 200))) as CommentTaskRow[]).map(mapTask);
    },
  };
}

let cached: AgentOperationsRepository | null = null;
export function agentOperationsRepository(): AgentOperationsRepository {
  if (cached) return cached;
  fs.mkdirSync(appDataDir, { recursive: true });
  const db = new Database(path.join(appDataDir, "governance.db"));
  db.pragma("journal_mode = WAL");
  cached = createAgentOperationsRepository(db);
  return cached;
}
