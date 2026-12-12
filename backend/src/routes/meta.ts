import { Router } from "express";
import { managementDataAvailable, managementDb } from "../db";
import { canReadPnl } from "../security/analyticsAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

export const metaRouter = Router();

const TABLES: Record<string, string> = {
  sales: "sales_lines",
  receivables: "receivables",
  pnl: "pnl_summary",
  pnl_detail: "pnl_detail",
  club: "club_lines",
  targets: "targets",
};

function jalaliTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" }).format(date);
}

metaRouter.get("/", (req: AuthedRequest, res) => {
  if (!managementDataAvailable()) return res.json({});
  const db = managementDb();
  const rows = db.prepare("SELECT key, value FROM meta").all() as Array<{ key: string; value: string }>;
  const meta = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const builtAt = meta.built_at_iso ?? "";
  const result: Record<string, Record<string, string>> = {};
  for (const [moduleName, table] of Object.entries(TABLES)) {
    if (!canReadPnl(req.user!.role) && (moduleName === "pnl" || moduleName === "pnl_detail")) continue;
    result[moduleName] = {
      generated_at_iso: builtAt,
      generated_at_jalali: jalaliTimestamp(builtAt),
      row_count: meta[`rows_${table}`] ?? "0",
      source: "management.db",
    };
  }
  res.json(result);
});
