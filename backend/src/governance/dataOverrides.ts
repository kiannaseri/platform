import type Database from "better-sqlite3";
import type { AiProvider } from "../ai/provider";

export interface DataOverridePlan {
  table: keyof typeof OVERRIDE_SCHEMA;
  selector: Record<string, string | number>;
  changes: Record<string, string | number>;
}

export const OVERRIDE_SCHEMA = {
  sales_lines: { select: ["invoice_key", "invoice_no", "customer_code", "customer_name", "center", "employee", "product_code", "product_name", "product_group", "year_jalali", "month_num"], change: ["customer_name", "center", "employee", "product_name", "product_group", "qty", "net_amount"] },
  targets: { select: ["target_type", "entity", "product_group", "year_jalali", "month_num"], change: ["entity", "product_group", "target_qty", "over_target_qty"] },
  club_lines: { select: ["invoice_key", "customer_code", "customer_name", "center", "cashier", "product_code", "product_name", "year_jalali", "month_num"], change: ["customer_name", "center", "cashier", "product_name", "qty", "net_sales", "credit_earned", "credit_used", "points_earned", "points_used"] },
  receivables: { select: ["customer_code", "customer_name", "invoice_no", "customer_group", "visitor", "year_jalali", "month_num"], change: ["customer_name", "customer_group", "visitor", "invoice_net_amount", "amount_paid", "amount_unpaid", "debt_age_days", "collection_delay_days"] },
  pnl_detail: { select: ["invoice_no", "customer_code", "customer_name", "center", "person", "person_role", "product_code", "product_name", "year_jalali", "month_num"], change: ["customer_name", "center", "person", "person_role", "product_name", "qty", "net_sales", "gross_profit", "net_profit"] },
  pnl_summary: { select: ["item_key", "item", "category", "year_jalali", "month_num", "month_seq"], change: ["item", "category", "amount_rial"] },
} as const;

function scalar(value: unknown): value is string | number {
  return (typeof value === "string" && value.trim().length > 0 && value.length <= 300) || (typeof value === "number" && Number.isFinite(value));
}

const numericColumns = new Set(["year_jalali", "month_num", "month_seq", "qty", "net_amount", "target_qty", "over_target_qty", "net_sales", "credit_earned", "credit_used", "points_earned", "points_used", "invoice_net_amount", "amount_paid", "amount_unpaid", "debt_age_days", "collection_delay_days", "gross_profit", "net_profit", "amount_rial"]);

function validColumnValue(key: string, value: unknown): value is string | number {
  return scalar(value) && (numericColumns.has(key) ? typeof value === "number" : typeof value === "string");
}

export function validateOverridePlan(raw: unknown): DataOverridePlan | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.table !== "string" || !(row.table in OVERRIDE_SCHEMA)) return null;
  const table = row.table as keyof typeof OVERRIDE_SCHEMA;
  if (!row.selector || typeof row.selector !== "object" || !row.changes || typeof row.changes !== "object") return null;
  const selector = Object.fromEntries(Object.entries(row.selector as Record<string, unknown>).filter(([key, value]) => (OVERRIDE_SCHEMA[table].select as readonly string[]).includes(key) && validColumnValue(key, value))) as Record<string, string | number>;
  const changes = Object.fromEntries(Object.entries(row.changes as Record<string, unknown>).filter(([key, value]) => (OVERRIDE_SCHEMA[table].change as readonly string[]).includes(key) && validColumnValue(key, value))) as Record<string, string | number>;
  if (!Object.keys(selector).length || !Object.keys(changes).length || Object.keys(selector).length > 6 || Object.keys(changes).length > 6) return null;
  return { table, selector, changes };
}

function whereClause(selector: Record<string, string | number>) {
  const entries = Object.entries(selector);
  return { sql: entries.map(([key], index) => `"${key}"=@s${index}`).join(" AND "), params: Object.fromEntries(entries.map(([, value], index) => [`s${index}`, value])) };
}

export function previewOverride(db: Database.Database, plan: DataOverridePlan): { affectedRows: number } {
  const where = whereClause(plan.selector);
  const affectedRows = Number((db.prepare(`SELECT COUNT(*) AS count FROM "${plan.table}" WHERE ${where.sql}`).get(where.params) as { count: number }).count);
  return { affectedRows };
}

export function applyOverride(db: Database.Database, plan: DataOverridePlan): number {
  const valid = validateOverridePlan(plan);
  if (!valid) throw new Error("invalid governed data override");
  const where = whereClause(valid.selector);
  const changes = Object.entries(valid.changes);
  const setSql = changes.map(([key], index) => `"${key}"=@c${index}`).join(",");
  const params = { ...where.params, ...Object.fromEntries(changes.map(([, value], index) => [`c${index}`, value])) };
  return db.prepare(`UPDATE "${valid.table}" SET ${setSql} WHERE ${where.sql}`).run(params).changes;
}

export async function planDataOverride(message: string, provider: AiProvider): Promise<DataOverridePlan | null> {
  const raw = await provider.complete({
    temperature: 0,
    maxTokens: 600,
    responseFormat: "json_object",
    messages: [{ role: "system", content: `فقط یک برنامه تغییر داده TeaShop بساز؛ پاسخ فقط JSON با table, selector, changes باشد. حذف ردیف مجاز نیست. selector باید حداقل یک شرط دقیق داشته باشد. فقط از این قرارداد استفاده کن: ${JSON.stringify(OVERRIDE_SCHEMA)}` }, { role: "user", content: message }],
  });
  try { return validateOverridePlan(JSON.parse(raw)); } catch { return null; }
}
