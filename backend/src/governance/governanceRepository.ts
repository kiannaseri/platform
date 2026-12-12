import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { appDataDir } from "../runtimePaths";
import type { VisibilityDimension, VisibilityRule } from "./dataGovernance";
import type { DataOverridePlan } from "./dataOverrides";

export type MemoryStatus = "approved" | "pending" | "rejected";

export interface AgentMemory {
  scope: string;
  key: string;
  value: string;
  status: MemoryStatus;
  updatedAt: string;
}

export interface ExternalContextInput {
  key: string;
  title: string;
  summary: string;
  effectiveAt: string;
  expiresAt: string;
  confidence: number;
  sourceUrl: string;
}

export interface ExternalContext extends ExternalContextInput { updatedAt: string }

export type FeedbackRating = "helpful" | "incorrect";
export interface AssistantFeedback {
  id: number; question: string; answer: string; rating: FeedbackRating; correction: string | null;
  status: MemoryStatus; submittedBy: string; reviewedBy: string | null; createdAt: string; reviewedAt: string | null;
}

export type PendingActionStatus = "pending" | "confirmed" | "cancelled" | "expired";
export interface PendingAssistantAction {
  id: string; kind: string; payload: Record<string, unknown>; summary: string;
  requestedBy: string; status: PendingActionStatus; createdAt: string; expiresAt: string; confirmedAt: string | null;
}

export interface GovernanceRepository {
  setVisibility(dimension: VisibilityDimension, value: string, active: boolean, actor: string): void;
  visibilityState(dimension: VisibilityDimension, value: string): boolean;
  activeVisibilityRules(): VisibilityRule[];
  remember(scope: string, key: string, value: string, status: MemoryStatus, actor: string): void;
  approvedMemory(limit?: number): AgentMemory[];
  upsertExternalContext(input: ExternalContextInput, actor: string): void;
  freshExternalContext(at?: Date): ExternalContext[];
  submitFeedback(input: { question: string; answer: string; rating: FeedbackRating; correction?: string | null }, actor: string, status?: MemoryStatus): AssistantFeedback;
  listFeedback(status?: MemoryStatus, limit?: number): AssistantFeedback[];
  reviewFeedback(id: number, status: Exclude<MemoryStatus, "pending">, actor: string): AssistantFeedback | null;
  createPendingAction(kind: string, payload: Record<string, unknown>, summary: string, actor: string, ttlMinutes?: number): PendingAssistantAction;
  pendingAction(id: string): PendingAssistantAction | null;
  confirmPendingAction(id: string, actor: string): PendingAssistantAction | null;
  cancelPendingAction(id: string, actor: string): PendingAssistantAction | null;
  recordRoutingLearning(question: string, route: "llm" | "agent", actor: string, answer?: string, conversation?: string): void;
  routingLearningHints(limit?: number): string[];
  addDataOverride(plan: DataOverridePlan, actor: string): number;
  activeDataOverrides(): Array<{ id: number; plan: DataOverridePlan }>;
  deactivateDataOverride(id: number, actor: string): void;
}

function mapPendingAction(row: Record<string, unknown>): PendingAssistantAction {
  return {
    id: String(row.id), kind: String(row.kind), payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>,
    summary: String(row.summary), requestedBy: String(row.requested_by), status: String(row.status) as PendingActionStatus,
    createdAt: String(row.created_at), expiresAt: String(row.expires_at), confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
  };
}

function initialize(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS visibility_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, dimension TEXT NOT NULL, value TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(dimension, value)
    );
    CREATE TABLE IF NOT EXISTS agent_memory (
      scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, status TEXT NOT NULL,
      updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(scope, key)
    );
    CREATE TABLE IF NOT EXISTS external_context (
      key TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL, effective_at TEXT NOT NULL,
      expires_at TEXT NOT NULL, confidence REAL NOT NULL, source_url TEXT NOT NULL,
      updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assistant_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, answer TEXT NOT NULL,
      rating TEXT NOT NULL, correction TEXT, status TEXT NOT NULL DEFAULT 'pending',
      submitted_by TEXT NOT NULL, reviewed_by TEXT, created_at TEXT NOT NULL, reviewed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS assistant_pending_actions (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload_json TEXT NOT NULL, summary TEXT NOT NULL,
      requested_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL, confirmed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS assistant_routing_learning (
      id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, route TEXT NOT NULL,
      answer_excerpt TEXT, conversation_excerpt TEXT, actor TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS data_override_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, plan_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
}

export function createGovernanceRepository(db: Database.Database): GovernanceRepository {
  initialize(db);
  return {
    setVisibility(dimension, value, active, actor) {
      db.prepare(`INSERT INTO visibility_rules(dimension,value,active,updated_by,updated_at)
        VALUES (?,?,?,?,?) ON CONFLICT(dimension,value) DO UPDATE SET active=excluded.active,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
        .run(dimension, value.trim(), active ? 1 : 0, actor, new Date().toISOString());
    },
    visibilityState(dimension, value) {
      const row = db.prepare("SELECT active FROM visibility_rules WHERE dimension=? AND value=?").get(dimension, value.trim()) as { active: number } | undefined;
      return row?.active === 1;
    },
    activeVisibilityRules() {
      return (db.prepare("SELECT id,dimension,value,active FROM visibility_rules WHERE active=1 ORDER BY id").all() as Array<{id:number;dimension:VisibilityDimension;value:string;active:number}>)
        .map((row) => ({ ...row, active: row.active === 1 }));
    },
    remember(scope, key, value, status, actor) {
      db.prepare(`INSERT INTO agent_memory(scope,key,value,status,updated_by,updated_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value,status=excluded.status,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
        .run(scope.trim(), key.trim(), value.trim(), status, actor, new Date().toISOString());
    },
    approvedMemory(limit = 50) {
      return db.prepare("SELECT scope,key,value,status,updated_at AS updatedAt FROM agent_memory WHERE status='approved' ORDER BY updated_at DESC LIMIT ?").all(Math.max(1, Math.min(limit, 200))) as AgentMemory[];
    },
    upsertExternalContext(input, actor) {
      const source = new URL(input.sourceUrl);
      if (source.protocol !== "https:" || source.username || source.password || !Number.isFinite(input.confidence) || !Number.isFinite(Date.parse(input.effectiveAt)) || !Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.parse(input.effectiveAt)) throw new Error("منبع، اعتبار یا تاریخ زمینه بیرونی معتبر نیست.");
      const confidence = Math.max(0, Math.min(1, input.confidence));
      db.prepare(`INSERT INTO external_context(key,title,summary,effective_at,expires_at,confidence,source_url,updated_by,updated_at)
        VALUES (@key,@title,@summary,@effectiveAt,@expiresAt,@confidence,@sourceUrl,@actor,@updatedAt)
        ON CONFLICT(key) DO UPDATE SET title=excluded.title,summary=excluded.summary,effective_at=excluded.effective_at,expires_at=excluded.expires_at,confidence=excluded.confidence,source_url=excluded.source_url,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
        .run({ ...input, confidence, actor, updatedAt: new Date().toISOString() });
    },
    freshExternalContext(at = new Date()) {
      return (db.prepare(`SELECT key,title,summary,effective_at AS effectiveAt,expires_at AS expiresAt,confidence,source_url AS sourceUrl,updated_at AS updatedAt
        FROM external_context WHERE expires_at >= ? AND effective_at <= ? ORDER BY effective_at DESC`).all(at.toISOString(), at.toISOString()) as ExternalContext[]);
    },
    submitFeedback(input, actor, status = "pending") {
      const now = new Date().toISOString();
      const result = db.prepare(`INSERT INTO assistant_feedback(question,answer,rating,correction,status,submitted_by,reviewed_by,created_at,reviewed_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(input.question.trim(), input.answer.trim(), input.rating, input.correction?.trim() || null, status, actor, status === "approved" ? actor : null, now, status === "approved" ? now : null);
      return db.prepare(`SELECT id,question,answer,rating,correction,status,submitted_by AS submittedBy,reviewed_by AS reviewedBy,created_at AS createdAt,reviewed_at AS reviewedAt FROM assistant_feedback WHERE id=?`).get(result.lastInsertRowid) as AssistantFeedback;
    },
    listFeedback(status, limit = 100) {
      const sql = `SELECT id,question,answer,rating,correction,status,submitted_by AS submittedBy,reviewed_by AS reviewedBy,created_at AS createdAt,reviewed_at AS reviewedAt FROM assistant_feedback${status ? " WHERE status=?" : ""} ORDER BY id DESC LIMIT ?`;
      return (status ? db.prepare(sql).all(status, Math.max(1, Math.min(limit, 200))) : db.prepare(sql).all(Math.max(1, Math.min(limit, 200)))) as AssistantFeedback[];
    },
    reviewFeedback(id, status, actor) {
      const now = new Date().toISOString();
      db.prepare("UPDATE assistant_feedback SET status=?,reviewed_by=?,reviewed_at=? WHERE id=?").run(status, actor, now, id);
      return (db.prepare(`SELECT id,question,answer,rating,correction,status,submitted_by AS submittedBy,reviewed_by AS reviewedBy,created_at AS createdAt,reviewed_at AS reviewedAt FROM assistant_feedback WHERE id=?`).get(id) as AssistantFeedback | undefined) ?? null;
    },
    createPendingAction(kind, payload, summary, actor, ttlMinutes = 15) {
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + Math.max(1, Math.min(ttlMinutes, 60)) * 60_000);
      const id = randomUUID();
      db.prepare(`INSERT INTO assistant_pending_actions(id,kind,payload_json,summary,requested_by,status,created_at,expires_at)
        VALUES (?,?,?,?,?,'pending',?,?)`).run(id, kind, JSON.stringify(payload), summary.trim(), actor, createdAt.toISOString(), expiresAt.toISOString());
      return mapPendingAction(db.prepare("SELECT * FROM assistant_pending_actions WHERE id=?").get(id) as Record<string, unknown>);
    },
    pendingAction(id) {
      const row = db.prepare("SELECT * FROM assistant_pending_actions WHERE id=?").get(id) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (row.status === "pending" && String(row.expires_at) < new Date().toISOString()) {
        db.prepare("UPDATE assistant_pending_actions SET status='expired' WHERE id=? AND status='pending'").run(id);
        row.status = "expired";
      }
      return mapPendingAction(row);
    },
    confirmPendingAction(id, actor) {
      const now = new Date().toISOString();
      const result = db.prepare(`UPDATE assistant_pending_actions SET status='confirmed',confirmed_at=?
        WHERE id=? AND requested_by=? AND status='pending' AND expires_at>=?`).run(now, id, actor, now);
      if (result.changes !== 1) return null;
      return mapPendingAction(db.prepare("SELECT * FROM assistant_pending_actions WHERE id=?").get(id) as Record<string, unknown>);
    },
    cancelPendingAction(id, actor) {
      const result = db.prepare("UPDATE assistant_pending_actions SET status='cancelled' WHERE id=? AND requested_by=? AND status='pending'").run(id, actor);
      if (result.changes !== 1) return null;
      return mapPendingAction(db.prepare("SELECT * FROM assistant_pending_actions WHERE id=?").get(id) as Record<string, unknown>);
    },
    recordRoutingLearning(question, route, actor) {
      db.prepare("INSERT INTO assistant_routing_learning(question,route,answer_excerpt,conversation_excerpt,actor,created_at) VALUES (?,?,?,?,?,?)")
        .run(question.trim().slice(0, 1000), route, null, null, actor, new Date().toISOString());
      db.prepare("DELETE FROM assistant_routing_learning WHERE id NOT IN (SELECT id FROM assistant_routing_learning ORDER BY id DESC LIMIT 500)").run();
    },
    routingLearningHints(limit = 20) {
      return (db.prepare("SELECT question,route,answer_excerpt FROM assistant_routing_learning ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.min(limit, 100))) as Array<{ question: string; route: string; answer_excerpt: string | null }>)
        .map((row) => `${row.question} => ${row.route}`);
    },
    addDataOverride(plan, actor) {
      return Number(db.prepare("INSERT INTO data_override_rules(plan_json,active,updated_by,updated_at) VALUES (?,1,?,?)")
        .run(JSON.stringify(plan), actor, new Date().toISOString()).lastInsertRowid);
    },
    activeDataOverrides() {
      return (db.prepare("SELECT id,plan_json FROM data_override_rules WHERE active=1 ORDER BY id").all() as Array<{ id: number; plan_json: string }>)
        .map((row) => ({ id: row.id, plan: JSON.parse(row.plan_json) as DataOverridePlan }));
    },
    deactivateDataOverride(id, actor) {
      db.prepare("UPDATE data_override_rules SET active=0,updated_by=?,updated_at=? WHERE id=?").run(actor, new Date().toISOString(), id);
    },
  };
}

let cached: GovernanceRepository | null = null;
export function governanceRepository(): GovernanceRepository {
  if (cached) return cached;
  fs.mkdirSync(appDataDir, { recursive: true });
  const db = new Database(path.join(appDataDir, "governance.db"));
  db.pragma("journal_mode = WAL");
  cached = createGovernanceRepository(db);
  return cached;
}
