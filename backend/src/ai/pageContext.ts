import Database from "better-sqlite3";
import type { AppRole } from "../security/authorization";
import { canReadPnl, isPnlIntent } from "../security/analyticsAccess";

export interface PageCalculationContext { years: number[]; months: number[]; dateFrom?: string; dateTo?: string; fields: Record<string, string[]> }
const FIELD_COLUMNS: Record<string, string[]> = { center: ["center", "entity"], centers: ["center", "entity"], employee: ["employee", "person", "visitor", "cashier", "entity"], employees: ["employee", "person", "visitor", "cashier", "entity"], cashier: ["cashier"], group: ["product_group", "customer_group"], groups: ["product_group", "customer_group"], product: ["product_name"], customer: ["customer_name"], invoiceType: ["invoice_type"], settlement: ["settlement_method"], types: ["target_type"], entities: ["entity", "employee", "person", "visitor", "cashier", "center"], acquisitionEmployees: [] };
export function parsePageContext(raw: unknown, role: AppRole): PageCalculationContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (!canReadPnl(role) && isPnlIntent(JSON.stringify(value))) return null;
  const years = Array.isArray(value.years) ? value.years.map(Number) : [];
  const months = Array.isArray(value.months) ? value.months.map(Number) : [];
  if (years.length > 20 || years.some(y => !Number.isInteger(y) || y < 1300 || y > 1500) || months.length > 12 || months.some(m => !Number.isInteger(m) || m < 1 || m > 12)) return null;
  const fields: Record<string, string[]> = {};
  for (const [key, items] of Object.entries(value.fields && typeof value.fields === "object" ? value.fields : {})) {
    if (key === "salesPeriod" || key === "acquisitionDays") {
      if (!Array.isArray(items) || items.some(item => typeof item !== "string") || (items.length && items.length !== 2)) return null;
      if (!items.length) continue;
      const [first, last] = items.map(Number);
      if (!Number.isInteger(first) || !Number.isInteger(last)
        || (key === "salesPeriod" ? first < 1300 || first > 1500 || last < 1 || last > 12 : first < 1 || last > 31 || first > last)) return null;
      fields[key] = items;
      continue;
    }
    if (!Object.hasOwn(FIELD_COLUMNS, key) || !Array.isArray(items) || items.length > 30 || items.some(v => typeof v !== "string" || v.length > 120)) return null;
    if (items.length) fields[key] = items;
  }
  for (const name of ["dateFrom", "dateTo"] as const) if (value[name] != null && !/^1[34]\d{2}\/(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(String(value[name]))) return null;
  return { years, months, fields, ...(value.dateFrom ? { dateFrom: String(value.dateFrom) } : {}), ...(value.dateTo ? { dateTo: String(value.dateTo) } : {}) };
}
export function pageContextIsActive(scope: PageCalculationContext) { return Boolean(scope.years.length || scope.months.length || scope.dateFrom || scope.dateTo || Object.keys(scope.fields).length); }
/** TEMP views are private to a separate connection; no shared cache or source is mutated. */
export function createPageReadView(source: Database.Database, scope: PageCalculationContext): Database.Database {
  const db = source.name && source.name !== ":memory:" ? new Database(source.name, { readonly: true, fileMustExist: true }) : new Database(source.serialize());
  const quote = (value: string | number) => String(db.prepare("SELECT quote(?)").pluck().get(value));
  try {
    for (const table of ["sales_lines", "receivables", "club_lines", "club_invoices", "targets", "pnl_detail", "pnl_summary"]) {
      const columns = new Set((db.prepare(`PRAGMA main.table_info(${table})`).all() as Array<{ name: string }>).map(row => row.name));
      if (!columns.size) continue;
      const clauses: string[] = [];
      if (scope.years.length) clauses.push(`year_jalali IN (${scope.years.map(quote).join(",")})`);
      if (scope.months.length) clauses.push(`month_num IN (${scope.months.map(quote).join(",")})`);
      for (const [field, values] of Object.entries(scope.fields)) {
        if (field === "salesPeriod" || field === "acquisitionDays" || field === "acquisitionEmployees") continue;
        // Invoice rows have no center/product/cashier column: inherit the
        // matching population from the already-filtered item-level TEMP view.
        if (table === "club_invoices") continue;
        // Target types select target rows; actuals are joined by their entity and period.
        if (field === "types" && table === "sales_lines") continue;
        if (field === "entities" && table === "sales_lines") {
          clauses.push(`(employee IN (${values.map(quote).join(",")}) OR center IN (${values.map(quote).join(",")}))`); continue;
        }
        const column = FIELD_COLUMNS[field].find(c => columns.has(c));
        // Never present a company-wide total as a filtered branch/person total.
        clauses.push(column ? `${column} IN (${values.map(quote).join(",")})` : "1=0");
      }
      if (table === "club_invoices" && Object.keys(scope.fields).length) clauses.push("EXISTS (SELECT 1 FROM club_lines AS filtered_club WHERE filtered_club.invoice_key=main.club_invoices.invoice_key AND filtered_club.customer_code=main.club_invoices.customer_code)");
      for (const [name, op] of [["dateFrom", ">="], ["dateTo", "<="]] as const) if (scope[name]) {
        const column = columns.has("invoice_date_jalali") ? "invoice_date_jalali" : columns.has("period_date") ? "period_date" : null;
        clauses.push(column ? `${column} ${op} ${quote(scope[name]!)}` : "1=0");
      }
      db.exec(`CREATE TEMP VIEW ${table} AS SELECT rowid AS rowid,* FROM main.${table} ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}`);
    }
    return db;
  } catch (error) { db.close(); throw error; }
}
