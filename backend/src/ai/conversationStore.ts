import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { appDataDir } from "../runtimePaths";
import crypto from "node:crypto";
import type { AnalyticsPresentation } from "../analytics/presentation";

export interface StoredConversationTurn {
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  presentation?: AnalyticsPresentation;
  appliedContext?: { period: string; filters: string[]; dataVersion?: string | null };
}

export interface ConversationSummary { id: string; title: string; updatedAt: string; snippet: string }

export interface ConversationState {
  lastQuestion?: string;
  currentPath?: string | null;
  lastTopic?: string;
  lastMetricIds?: string[];
  lastDimension?: string | null;
  lastTools?: string[];
  lastPresentationId?: string | null;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface ConversationStore {
  history(username: string, conversationId: string, limit?: number): StoredConversationTurn[];
  appendExchange(username: string, conversationId: string, userText: string, assistantText: string, metadata?: { presentation?: AnalyticsPresentation; appliedContext?: StoredConversationTurn["appliedContext"] }): void;
  list(username: string, search?: string): ConversationSummary[];
  create(username: string, title: string, scope?: "main" | "lab"): ConversationSummary;
  rename(username: string, conversationId: string, title: string): boolean;
  state(username: string, conversationId: string): ConversationState | null;
  mergeState(username: string, conversationId: string, patch: ConversationState): ConversationState;
  clear(username: string, conversationId: string): void;
}

function initialize(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assistant_conversation_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_assistant_conversation
      ON assistant_conversation_messages(username, conversation_id, id);
    CREATE TABLE IF NOT EXISTS assistant_conversation_state (
      username TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(username, conversation_id)
    );
    CREATE TABLE IF NOT EXISTS assistant_conversations (
      username TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY(username,id)
    );
  `);
  const columns = db.prepare("PRAGMA table_info(assistant_conversation_messages)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "metadata_json")) db.exec("ALTER TABLE assistant_conversation_messages ADD COLUMN metadata_json TEXT");
  db.exec(`INSERT OR IGNORE INTO assistant_conversations(username,id,title,updated_at)
    SELECT username,conversation_id,CASE WHEN conversation_id='main' THEN 'گفتگوی اصلی' ELSE conversation_id END,MAX(created_at)
    FROM assistant_conversation_messages GROUP BY username,conversation_id`);
}

function parseState(value: unknown): ConversationState | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as ConversationState : null;
  } catch {
    return null;
  }
}

function safeState(value: ConversationState): ConversationState {
  // JSON round-trip rejects functions/prototypes and gives SQLite a stable value.
  const parsed = JSON.parse(JSON.stringify(value)) as ConversationState;
  return { ...parsed, updatedAt: new Date().toISOString() };
}

export function createConversationStore(db: Database.Database): ConversationStore {
  initialize(db);
  return {
    history(username, conversationId, limit = 40) {
      const safeLimit = Math.max(1, Math.min(limit, 100));
      return db.prepare(`
        SELECT role, text, created_at AS createdAt, metadata_json AS metadataJson FROM (
          SELECT id, role, text, created_at, metadata_json
          FROM assistant_conversation_messages
          WHERE username = ? AND conversation_id = ?
          ORDER BY id DESC LIMIT ?
        ) ORDER BY id
      `).all(username, conversationId, safeLimit).map((raw) => {
        const row = raw as StoredConversationTurn & { metadataJson?: string };
        const { metadataJson, ...turn } = row;
        return { ...turn, ...parseState(metadataJson) } as StoredConversationTurn;
      });
    },
    appendExchange(username, conversationId, userText, assistantText, metadata) {
      const now = new Date().toISOString();
      const insert = db.prepare(`INSERT INTO assistant_conversation_messages
        (username, conversation_id, role, text, created_at,metadata_json) VALUES (?, ?, ?, ?, ?,?)`);
      db.transaction(() => {
        db.prepare(`INSERT INTO assistant_conversations(username,id,title,updated_at) VALUES (?,?,?,?)
          ON CONFLICT(username,id) DO UPDATE SET updated_at=excluded.updated_at`).run(username, conversationId, userText.trim().slice(0, 70), now);
        insert.run(username, conversationId, "user", userText.trim(), now, null);
        insert.run(username, conversationId, "assistant", assistantText.trim(), now, metadata ? JSON.stringify(metadata) : null);
        db.prepare(`DELETE FROM assistant_conversation_messages
          WHERE username = ? AND conversation_id = ? AND id NOT IN (
            SELECT id FROM assistant_conversation_messages
            WHERE username = ? AND conversation_id = ? ORDER BY id DESC LIMIT 200
          )`).run(username, conversationId, username, conversationId);
      })();
    },
    list(username, search = "") {
      return db.prepare(`SELECT c.id,c.title,c.updated_at AS updatedAt,
        COALESCE((SELECT text FROM assistant_conversation_messages m WHERE m.username=c.username AND m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1),'') AS snippet
        FROM assistant_conversations c WHERE c.username=? AND (c.title LIKE ? OR EXISTS(
          SELECT 1 FROM assistant_conversation_messages m WHERE m.username=c.username AND m.conversation_id=c.id AND m.text LIKE ?))
        ORDER BY c.updated_at DESC LIMIT 100`).all(username, `%${search.slice(0, 200)}%`, `%${search.slice(0, 200)}%`) as ConversationSummary[];
    },
    create(username, title, scope = "main") {
      const item = { id: `${scope === "lab" ? "lab_" : ""}${crypto.randomUUID()}`, title: title.trim().slice(0, 100) || "گفتگوی تازه", updatedAt: new Date().toISOString(), snippet: "" };
      db.prepare("INSERT INTO assistant_conversations(username,id,title,updated_at) VALUES (?,?,?,?)").run(username, item.id, item.title, item.updatedAt);
      return item;
    },
    rename(username, conversationId, title) {
      return db.prepare("UPDATE assistant_conversations SET title=?,updated_at=? WHERE username=? AND id=?").run(title.trim().slice(0, 100), new Date().toISOString(), username, conversationId).changes > 0;
    },
    state(username, conversationId) {
      const row = db.prepare("SELECT state_json AS stateJson FROM assistant_conversation_state WHERE username = ? AND conversation_id = ?")
        .get(username, conversationId) as { stateJson?: string } | undefined;
      return parseState(row?.stateJson);
    },
    mergeState(username, conversationId, patch) {
      const current = this.state(username, conversationId) ?? {};
      const next = safeState({ ...current, ...patch });
      db.prepare(`INSERT INTO assistant_conversation_state(username, conversation_id, state_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(username, conversation_id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at`)
        .run(username, conversationId, JSON.stringify(next), next.updatedAt);
      return next;
    },
    clear(username, conversationId) {
      db.transaction(() => {
        db.prepare("DELETE FROM assistant_conversation_messages WHERE username = ? AND conversation_id = ?")
          .run(username, conversationId);
        db.prepare("DELETE FROM assistant_conversation_state WHERE username = ? AND conversation_id = ?")
          .run(username, conversationId);
        db.prepare("DELETE FROM assistant_conversations WHERE username=? AND id=?").run(username, conversationId);
      })();
    },
  };
}

let cached: ConversationStore | null = null;
export function conversationStore(): ConversationStore {
  if (cached) return cached;
  fs.mkdirSync(appDataDir, { recursive: true });
  const db = new Database(path.join(appDataDir, "assistant-conversations.db"));
  db.pragma("journal_mode = WAL");
  cached = createConversationStore(db);
  return cached;
}
