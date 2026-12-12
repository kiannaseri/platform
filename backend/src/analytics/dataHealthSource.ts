import type Database from "better-sqlite3";
import { managementDataAvailable, managementDb } from "../db";
import { TSHOP_SOURCE_FILES } from "../scripts/buildTshopData";
import { buildDataHealthReport, type DataHealthReport, type DatasetProfile } from "./dataHealth";

interface DatasetRule {
  id: string;
  label: string;
  source: string;
  table: string;
  requiredColumns: string[];
  duplicateSql: string;
  invalidSql: string;
  latestPeriodSql: string;
}

const RULES: DatasetRule[] = [
  {
    id: "sales", label: "فروش", source: TSHOP_SOURCE_FILES.sales, table: "sales_lines",
    requiredColumns: ["invoice_key", "invoice_date_jalali", "product_code", "product_name", "net_amount"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT invoice_key, product_code, product_name, qty, net_amount FROM sales_lines GROUP BY invoice_key, product_code, product_name, qty, net_amount HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM sales_lines WHERE month_num NOT BETWEEN 1 AND 12 OR year_jalali < 1300 OR net_amount IS NULL",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM sales_lines",
  },
  {
    id: "receivables", label: "مانده مطالبات", source: TSHOP_SOURCE_FILES.receivables, table: "receivables",
    requiredColumns: ["customer_name", "invoice_no", "invoice_date_jalali", "invoice_net_amount", "amount_unpaid"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT customer_code, invoice_no FROM receivables GROUP BY customer_code, invoice_no HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM receivables WHERE month_num NOT BETWEEN 1 AND 12 OR amount_unpaid < 0 OR amount_paid < 0 OR debt_age_days < 0",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM receivables",
  },
  {
    id: "pnl", label: "سود و زیان کل", source: TSHOP_SOURCE_FILES.pnlSummary, table: "pnl_summary",
    requiredColumns: ["item", "item_key", "category", "period_date", "amount_rial"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT item, year_jalali, month_num FROM pnl_summary GROUP BY item, year_jalali, month_num HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM pnl_summary WHERE month_num NOT BETWEEN 1 AND 12 OR year_jalali < 1300",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM pnl_summary",
  },
  {
    id: "pnl_detail", label: "سودآوری تفصیلی", source: TSHOP_SOURCE_FILES.pnlDetail, table: "pnl_detail",
    requiredColumns: ["center", "invoice_no", "invoice_date_jalali", "product_name", "net_sales"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT invoice_no, product_code, person, qty, net_sales FROM pnl_detail GROUP BY invoice_no, product_code, person, qty, net_sales HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM pnl_detail WHERE month_num NOT BETWEEN 1 AND 12 OR year_jalali < 1300 OR net_sales IS NULL",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM pnl_detail",
  },
  {
    id: "club", label: "باشگاه مشتریان", source: TSHOP_SOURCE_FILES.club, table: "club_lines",
    requiredColumns: ["customer_code", "invoice_key", "invoice_date_jalali", "product_name", "net_sales"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT invoice_key, product_code, customer_code, qty, net_sales FROM club_lines GROUP BY invoice_key, product_code, customer_code, qty, net_sales HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM club_lines WHERE month_num NOT BETWEEN 1 AND 12 OR recency_days < 0 OR frequency < 0",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM club_lines",
  },
  {
    id: "targets", label: "تارگت‌ها", source: TSHOP_SOURCE_FILES.sales, table: "targets",
    requiredColumns: ["target_type", "entity", "year_jalali", "month_num", "target_qty"],
    duplicateSql: "SELECT COUNT(*) count FROM (SELECT target_type, entity, product_group, year_jalali, month_num FROM targets GROUP BY target_type, entity, product_group, year_jalali, month_num HAVING COUNT(*) > 1)",
    invalidSql: "SELECT COUNT(*) count FROM targets WHERE month_num NOT BETWEEN 1 AND 12 OR target_qty < 0 OR over_target_qty < 0",
    latestPeriodSql: "SELECT MAX(year_jalali || '/' || printf('%02d', month_num)) value FROM targets",
  },
];

function scalar(db: Database.Database, sql: string): number {
  const row = db.prepare(sql).get() as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

function profile(db: Database.Database, rule: DatasetRule, builtAt: string): DatasetProfile {
  const rowCount = scalar(db, `SELECT COUNT(*) count FROM ${rule.table}`);
  const missingExpression = rule.requiredColumns
    .map((column) => `CASE WHEN ${column} IS NULL OR TRIM(CAST(${column} AS TEXT)) = '' THEN 1 ELSE 0 END`)
    .join(" + ");
  const latest = db.prepare(rule.latestPeriodSql).get() as { value?: string | null } | undefined;
  return {
    id: rule.id,
    label: rule.label,
    source: `${rule.source} / ${rule.table}`,
    rowCount,
    requiredValueCount: rowCount * rule.requiredColumns.length,
    missingRequiredValueCount: scalar(db, `SELECT COALESCE(SUM(${missingExpression}), 0) count FROM ${rule.table}`),
    duplicateKeyCount: scalar(db, rule.duplicateSql),
    invalidValueCount: scalar(db, rule.invalidSql),
    updatedAt: builtAt,
    latestPeriod: latest?.value ?? null,
    expectedFreshnessHours: 1080,
  };
}

export function gatherDataHealthReport(): DataHealthReport {
  if (!managementDataAvailable()) return buildDataHealthReport([]);
  const db = managementDb();
  const builtAt = (db.prepare("SELECT value FROM meta WHERE key = 'built_at_iso'").get() as { value?: string } | undefined)?.value ?? new Date(0).toISOString();
  return buildDataHealthReport(RULES.map((rule) => profile(db, rule, builtAt)));
}
