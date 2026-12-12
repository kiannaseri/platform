import fs from "node:fs";
import path from "node:path";
import { config } from "../config";
import { isTshopRefreshRunning, refreshTshopData } from "./tshopDataRefresh";

const CLOCK = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const RETRY_DELAY_MS = 5 * 60_000;
const MAX_ATTEMPTS = 3;

export function parseSyncTimes(value: string) {
  const times = [...new Set(value.split(",").map((time) => time.trim()))].sort();
  if (times.length !== 2 || !times.every((time) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new Error("TSHOP_SYNC_TIMES must contain two distinct HH:mm times");
  }
  return times;
}

export function latestSyncSlot(now: Date, times: readonly string[]): string {
  const parts = Object.fromEntries(CLOCK.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const time = [...times].reverse().find((candidate) => candidate <= `${parts.hour}:${parts.minute}`);
  if (time) return `${today}T${time}`;
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return `${yesterday}T${times.at(-1)}`;
}

interface Checkpoint { slot: string; attempts: number; attemptedAt: number; completed: boolean }

export function startTshopSyncScheduler(): void {
  if (!config.syncInbox || !config.etlEnabled) return;
  if (!process.env.STORAGE_ROOT) {
    console.error("[scheduled-sync] persistent STORAGE_ROOT is required");
    return;
  }
  let times: string[];
  try { times = parseSyncTimes(process.env.TSHOP_SYNC_TIMES ?? "08:00,20:00"); }
  catch { console.error("[scheduled-sync] set two distinct times in TSHOP_SYNC_TIMES"); return; }
  const statePath = path.join(config.appDataDir, "scheduled-sync.json");
  let checkpoint: Checkpoint | undefined;
  try {
    checkpoint = JSON.parse(fs.readFileSync(statePath, "utf8")) as Checkpoint;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("[scheduled-sync] could not read persisted schedule state");
      return;
    }
  }
  function persist(state: Checkpoint) {
    const temporary = `${statePath}.tmp`;
    fs.mkdirSync(config.appDataDir, { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(state));
    fs.renameSync(temporary, statePath);
    checkpoint = state;
  }
  async function tick() {
    if (isTshopRefreshRunning()) return;
    const now = new Date();
    const slot = latestSyncSlot(now, times);
    const previous = checkpoint?.slot === slot ? checkpoint : undefined;
    if (previous && (previous.completed || previous.attempts >= MAX_ATTEMPTS || now.getTime() - previous.attemptedAt < RETRY_DELAY_MS)) return;
    const attempt = { slot, attempts: (previous?.attempts ?? 0) + 1, attemptedAt: now.getTime(), completed: false };
    try {
      persist(attempt);
      await refreshTshopData({ source: "scheduled-sync", actor: "scheduled-sync", scheduledSlot: slot });
      persist({ ...attempt, completed: true });
    } catch {
      console.warn("[scheduled-sync] slot %s attempt %d/%d did not finish", slot, attempt.attempts, MAX_ATTEMPTS);
    }
  }
  setImmediate(() => void tick());
  setInterval(() => void tick(), 60_000).unref();
}
