import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { appDataDir } from "../runtimePaths";
import { accountKey, type AppAccount } from "../security/userAccounts";
import { AiProviderError } from "./provider";

export interface AiControlPolicy {
  learningEnabled: boolean;
  systemMonthlyTokens: number;
  agentLimits: Record<string, number>;
}

export const DEFAULT_AI_POLICY: AiControlPolicy = {
  learningEnabled: true, systemMonthlyTokens: 100_000, agentLimits: {},
};

interface BudgetContext {
  account?: AppAccount;
  agentId?: string;
  outcome: { limitReached?: boolean; calls?: number; terminalProviderError?: AiProviderError };
}
const context = new AsyncLocalStorage<BudgetContext>();
export function withRequestAccount<T>(account: AppAccount, work: () => T): T {
  return context.run({ account, outcome: {} }, work);
}
export function withAiAgent<T>(agentId: string, work: () => T): T {
  return context.run({ ...(context.getStore() ?? { outcome: {} }), agentId }, work);
}
export function withSystemBudget<T>(agentId: string, work: () => T): T {
  return context.run({ agentId, outcome: {} }, work);
}
export const activeAccount = () => context.getStore()?.account;
export const aiLimitWasReached = () => context.getStore()?.outcome.limitReached === true;
export const tokenMonth = (date = new Date()) => date.toISOString().slice(0, 7);
export const userTokenSubject = (username: string) => `user:${accountKey(username)}`;
export const agentTokenSubject = (agentId: string) => `agent:${agentId}`;

export function createTokenBudget(db: Database.Database, now: () => Date = () => new Date()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_control_policy (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_token_totals (
      subject TEXT NOT NULL, month TEXT NOT NULL, used INTEGER NOT NULL,
      PRIMARY KEY(subject,month)
    );
  `);
  const policy = () => {
    const row = db.prepare("SELECT body FROM ai_control_policy WHERE id=1").get() as { body: string } | undefined;
    return row ? JSON.parse(row.body) as AiControlPolicy : DEFAULT_AI_POLICY;
  };
  const read = db.prepare("SELECT used FROM ai_token_totals WHERE subject=? AND month=?");
  const add = db.prepare(`INSERT INTO ai_token_totals(subject,month,used) VALUES (?,?,?)
    ON CONFLICT(subject,month) DO UPDATE SET used=MAX(0,used+excluded.used)`);
  const used = (subject: string, month = tokenMonth(now())) => (read.get(subject, month) as { used: number } | undefined)?.used ?? 0;
  return {
    policy,
    setPolicy(value: AiControlPolicy) {
      db.prepare("INSERT INTO ai_control_policy(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(JSON.stringify(value));
    },
    used,
    reserve(amount: number, subjects: ReadonlyArray<{ id: string; limit: number | null }>) {
      const month = tokenMonth(now());
      const reserved = db.transaction(() => {
        if (subjects.some(({ id, limit }) => limit !== null && used(id, month) + amount > limit)) return false;
        for (const { id } of subjects) add.run(id, month, amount);
        return true;
      }).immediate();
      if (!reserved) return null;
      let settled = false;
      return (actual: number) => {
        if (settled || !Number.isSafeInteger(actual) || actual < 0) return;
        db.transaction(() => {
          for (const { id } of subjects) add.run(id, month, actual - amount);
        }).immediate();
        settled = true;
      };
    },
  };
}

let repository: ReturnType<typeof createTokenBudget> | undefined;
export function tokenBudget() {
  if (!repository) {
    fs.mkdirSync(appDataDir, { recursive: true });
    const db = new Database(path.join(appDataDir, "ai-token-usage.db"));
    db.pragma("journal_mode = WAL");
    repository = createTokenBudget(db);
  }
  return repository;
}

function reportedUsage(payload: unknown): number | undefined {
  const usage = (payload as { usage?: { total_tokens?: unknown; input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number } } | null)?.usage;
  if (!usage) return undefined;
  if (typeof usage.total_tokens === "number" && Number.isSafeInteger(usage.total_tokens) && usage.total_tokens >= 0) return usage.total_tokens;
  const input = usage.input_tokens ?? usage.prompt_tokens;
  const output = usage.output_tokens ?? usage.completion_tokens;
  return Number.isSafeInteger(input) && Number.isSafeInteger(output) && input! >= 0 && output! >= 0 ? input! + output! : undefined;
}

export function budgetedModelFetch(baseFetch: typeof fetch, repositoryForRequest = tokenBudget): typeof fetch {
  return async (url, init) => {
    if (typeof init?.body !== "string") throw new Error("Missing model request body");
    const body = JSON.parse(init.body) as { model?: string; max_output_tokens?: number; max_completion_tokens?: number; max_tokens?: number };
    const output = body.max_output_tokens ?? body.max_completion_tokens ?? body.max_tokens ?? 2048;
    const estimated = Buffer.byteLength(init.body, "utf8") + 256 + output;
    const state = context.getStore();
    if (state?.outcome.terminalProviderError) throw state.outcome.terminalProviderError;
    if (state?.account && (state.outcome.calls ?? 0) >= 8) {
      state.outcome.limitReached = true;
      throw new AiProviderError("Per-request AI call limit reached", { provider: body.model ?? "model", status: 429 });
    }
    const repo = repositoryForRequest();
    const policy = repo.policy();
    const account = state?.account;
    const subjects = [account
      ? { id: userTokenSubject(account.username), limit: account.role === "owner" ? null : account.monthlyTokens ?? 0 }
      : { id: "system", limit: policy.systemMonthlyTokens }];
    if (state?.agentId) subjects.push({ id: agentTokenSubject(state.agentId), limit: account?.role === "owner" ? null : policy.agentLimits[state.agentId] ?? null });
    const settle = repo.reserve(estimated, subjects);
    if (!settle) {
      if (state) state.outcome.limitReached = true;
      throw new AiProviderError("Internal AI token budget reached", { provider: body.model ?? "model", status: 429 });
    }

    // Unknown transport failures keep the reservation. The provider may already
    // have processed the call when the connection closed.
    if (state?.account) state.outcome.calls = (state.outcome.calls ?? 0) + 1;
    const response = await baseFetch(url, init);
    if (response.ok) {
      const actual = reportedUsage(await response.clone().json().catch(() => null));
      if (actual !== undefined) settle(actual);
    } else if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      settle(0);
      if (state && [401, 403].includes(response.status)) {
        const payload = await response.clone().json().catch(() => null) as { error?: { code?: string } } | null;
        const code = payload?.error?.code;
        state.outcome.terminalProviderError = new AiProviderError("AI provider refused this request", {
          provider: body.model ?? "model", status: response.status,
          upstreamCode: code && /^[a-z0-9_]{1,60}$/i.test(code) ? code : undefined,
        });
      }
    }
    return response;
  };
}
