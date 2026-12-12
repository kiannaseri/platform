import type Database from "better-sqlite3";

interface VersionedAnalysis {
  dataVersion: string | null;
}

export function readDataVersion(db: Database.Database): string | null {
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'built_at_iso' LIMIT 1")
      .get() as { value?: unknown } | undefined;
    return typeof row?.value === "string" && row.value.trim() ? row.value.trim() : null;
  } catch {
    return null;
  }
}

export function shouldScheduleStartupAnalysis(
  currentVersion: string | null,
  latestCompleted: VersionedAnalysis | null,
): boolean {
  if (!latestCompleted) return true;
  if (!currentVersion) return false;
  return latestCompleted.dataVersion !== currentVersion;
}
