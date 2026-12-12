import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createSourceReader, type AudienceObservation, type Observation, type WatchTarget } from "./sourceReader";
import { watchTargets } from "./targets";

type Check = { status: Observation["status"] | "error"; amount: number | null; checkedAt: string; error: string | null };
type Run = { day: string; state: "running" | "finished"; startedAt: string; finishedAt: string | null };
type AudienceRow = Omit<AudienceObservation, "hasDescription" | "hasImage" | "hasReturnPolicy"> & {
  day: string; checkedAt: string; hasDescription: number; hasImage: number; hasReturnPolicy: number;
};
const audienceData = (row: AudienceRow) => ({
  ...row, hasDescription: Boolean(row.hasDescription), hasImage: Boolean(row.hasImage), hasReturnPolicy: Boolean(row.hasReturnPolicy),
});
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" });
const enabled = () => process.env.MARKET_WATCH_ENABLED !== "false";
const interval = 10 * 60_000;

export function createMarketMonitor(db: Database.Database, targets: readonly WatchTarget[], makeReader = createSourceReader, gapMs = 400) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS market_watch_runs (
      day TEXT PRIMARY KEY, state TEXT NOT NULL, startedAt TEXT NOT NULL, finishedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS market_watch_checks (
      day TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL, amount INTEGER, checkedAt TEXT NOT NULL, error TEXT,
      PRIMARY KEY(day, target)
    );
    CREATE INDEX IF NOT EXISTS market_watch_check_target ON market_watch_checks(target, day DESC);
    CREATE TABLE IF NOT EXISTS market_watch_audience (
      day TEXT NOT NULL, target TEXT NOT NULL, checkedAt TEXT NOT NULL, score REAL, ratingCount INTEGER,
      reviewCount INTEGER, hasDescription INTEGER NOT NULL, hasImage INTEGER NOT NULL, hasReturnPolicy INTEGER NOT NULL,
      PRIMARY KEY(day, target)
    );
    CREATE INDEX IF NOT EXISTS market_watch_audience_target ON market_watch_audience(target, day DESC);
  `);
  const lease = db.prepare(`INSERT INTO market_watch_runs VALUES (?, 'running', ?, NULL)
    ON CONFLICT(day) DO UPDATE SET state='running', startedAt=excluded.startedAt, finishedAt=NULL
    WHERE (market_watch_runs.state='running' AND market_watch_runs.startedAt < ?)
      OR (market_watch_runs.state='finished' AND ? = 1 AND market_watch_runs.finishedAt < ?)`);
  const write = db.prepare(`INSERT INTO market_watch_checks VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(day, target) DO UPDATE SET status=excluded.status, amount=excluded.amount, checkedAt=excluded.checkedAt, error=excluded.error`);
  const lastChecks = db.prepare(`SELECT status, amount, checkedAt, error FROM market_watch_checks WHERE target = ? ORDER BY day DESC LIMIT 1`);
  const lastValid = db.prepare(`SELECT status, amount, checkedAt, error FROM market_watch_checks
    WHERE target = ? AND status IN ('available', 'unavailable') ORDER BY day DESC LIMIT 2`);
  const writeAudience = db.prepare(`INSERT OR REPLACE INTO market_watch_audience VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const audienceHistory = db.prepare(`SELECT day, checkedAt, score, ratingCount, reviewCount, hasDescription, hasImage, hasReturnPolicy
    FROM market_watch_audience WHERE target = ? ORDER BY day DESC LIMIT ?`);
  const todayCheck = db.prepare(`SELECT checks.status, audience.day AS hasAudience FROM market_watch_checks AS checks
    LEFT JOIN market_watch_audience AS audience ON audience.day = checks.day AND audience.target = checks.target
    WHERE checks.day = ? AND checks.target = ?`);
  const clearOld = db.prepare("DELETE FROM market_watch_checks WHERE day < ?");
  const clearAudience = db.prepare("DELETE FROM market_watch_audience WHERE day < ?");
  const clearRuns = db.prepare("DELETE FROM market_watch_runs WHERE day < ?");
  const running = db.prepare("SELECT day, state, startedAt, finishedAt FROM market_watch_runs ORDER BY day DESC LIMIT 1");
  const finish = db.prepare("UPDATE market_watch_runs SET state='finished', finishedAt=? WHERE day = ? AND startedAt = ?");
  let active: Promise<void> | null = null;

  function start(force = false, now = new Date()) {
    if (active || !enabled()) return false;
    const day = dayFormat.format(now);
    const since = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
    const started = now.toISOString();
    if (!lease.run(day, started, since(18), Number(force), since(30)).changes) return false;
    async function run() {
      try {
        const read = makeReader();
        for (const [index, target] of targets.entries()) {
          const existing = todayCheck.get(day, target.id) as { status: string; hasAudience: string | null } | undefined;
          if (existing?.hasAudience && existing.status !== "error") continue;
          try {
            const result = await read(target);
            const checkedAt = new Date().toISOString();
            db.transaction(() => {
              write.run(day, target.id, result.status, result.amount, checkedAt, null);
              const info = result.audience;
              if (info) writeAudience.run(day, target.id, checkedAt, info.score, info.ratingCount, info.reviewCount,
                Number(info.hasDescription), Number(info.hasImage), Number(info.hasReturnPolicy));
            })();
          } catch (error) {
            const code = error instanceof Error && /^(?:robots-(?:unavailable|disallowed)|http-\d{3}|offer-not-confirmed|response-size|source-not-allowed)$/.test(error.message) ? error.message : "connection-failed";
            write.run(day, target.id, "error", null, new Date().toISOString(), code);
          }
          if (index < targets.length - 1) await delay(gapMs);
        }
        db.transaction(() => {
          finish.run(new Date().toISOString(), day, started);
          const cutoff = dayFormat.format(new Date(now.getTime() - 180 * 86400_000));
          clearOld.run(cutoff);
          clearAudience.run(cutoff);
          clearRuns.run(cutoff);
        })();
      } catch (error) {
        console.error("[market-watch] incomplete run", error instanceof Error ? error.name : "unknown failure");
      }
    }
    active = run().finally(() => { active = null; });
    return true;
  }
  return {
    start,
    done: () => active ?? Promise.resolve(),
    status() {
      return {
        enabled: enabled(),
        run: (running.get() as Run | undefined) ?? null,
        items: targets.map(({ id, url }) => {
          const [current, previous] = lastValid.all(id) as Check[];
          const [audience, previousAudience] = (audienceHistory.all(id, 2) as AudienceRow[]).map(audienceData);
          return { id, url, lastCheck: (lastChecks.get(id) as Check | undefined) ?? null,
            lastValid: current ?? null, previousPrice: previous?.amount ?? null, audience: audience ?? null,
            previousAudience: previousAudience ?? null };
        }),
      };
    },
    history(id: string) {
      if (!targets.some((target) => target.id === id)) return null;
      return db.prepare(`SELECT day, status, amount FROM market_watch_checks WHERE target = ? AND status <> 'error'
        ORDER BY day DESC LIMIT 30`).all(id);
    },
    audienceHistory(id: string) {
      if (!targets.some((target) => target.id === id)) return null;
      return (audienceHistory.all(id, 30) as AudienceRow[]).map(audienceData);
    },
  };
}

export function marketMonitor(directory: string) {
  let instance: ReturnType<typeof createMarketMonitor> | undefined;
  const get = () => {
    if (!instance) {
      mkdirSync(directory, { recursive: true });
      const db = new Database(path.join(directory, "market-watch.db"));
      db.pragma("journal_mode = WAL");
      instance = createMarketMonitor(db, watchTargets);
    }
    return instance;
  };
  return {
    get,
    startSchedule() {
      if (!enabled()) return;
      const tick = () => {
        try { get().start(); }
        catch (error) { console.error("[market-watch] unable to start", error instanceof Error ? error.name : "unknown failure"); }
      };
      setImmediate(tick);
      setInterval(tick, interval).unref();
    },
  };
}
