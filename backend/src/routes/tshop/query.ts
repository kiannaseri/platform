import type Database from "better-sqlite3";

export interface DashboardFilters {
  years?: string[];
  months?: string[];
  centers?: string[];
  employees?: string[];
  groups?: string[];
  types?: string[];
  entities?: string[];
}

export function stringArray(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  const values = Array.isArray(value) ? value : [value];
  const result = values.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return result.length ? result.map((item) => item.trim()) : undefined;
}

export function parseDashboardFilters(query: Record<string, unknown>): DashboardFilters {
  return {
    years: stringArray(query.years),
    months: stringArray(query.months),
    centers: stringArray(query.centers),
    employees: stringArray(query.employees),
    groups: stringArray(query.groups),
    types: stringArray(query.types),
    entities: stringArray(query.entities),
  };
}

function addInClause(
  clauses: string[],
  params: Record<string, string | number>,
  column: string,
  values: string[] | undefined,
  prefix: string,
) {
  if (!values?.length) return;
  const names = values.map((value, index) => {
    const key = `${prefix}${index}`;
    params[key] = value;
    return `@${key}`;
  });
  clauses.push(`${column} IN (${names.join(",")})`);
}

export function salesWhere(filters: DashboardFilters, forcedClauses: string[] = []) {
  const clauses = [...forcedClauses];
  const params: Record<string, string | number> = {};
  addInClause(clauses, params, "year_jalali", filters.years, "year");
  addInClause(clauses, params, "month_num", filters.months, "month");
  addInClause(clauses, params, "center", filters.centers, "center");
  addInClause(clauses, params, "employee", filters.employees, "employee");
  addInClause(clauses, params, "product_group", filters.groups, "group");
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

export function periodWhere(filters: DashboardFilters, aliases?: { year?: string; month?: string }) {
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  addInClause(clauses, params, aliases?.year ?? "year_jalali", filters.years, "year");
  addInClause(clauses, params, aliases?.month ?? "month_num", filters.months, "month");
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

export function targetWhere(filters: DashboardFilters) {
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  addInClause(clauses, params, "year_jalali", filters.years, "year");
  addInClause(clauses, params, "month_num", filters.months, "month");
  addInClause(clauses, params, "target_type", filters.types, "type");
  addInClause(clauses, params, "entity", filters.entities, "entity");
  addInClause(clauses, params, "product_group", filters.groups, "group");
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

export function filterOptions(db: Database.Database) {
  const rows = <T extends object>(sql: string) => db.prepare(sql).all() as T[];
  return {
    years: rows<{ value: number }>("SELECT DISTINCT year_jalali AS value FROM sales_lines ORDER BY value DESC").map((r) => r.value),
    months: rows<{ value: number }>("SELECT DISTINCT month_num AS value FROM sales_lines ORDER BY value").map((r) => r.value),
    centers: rows<{ value: string }>("SELECT DISTINCT center AS value FROM sales_lines WHERE center <> '' ORDER BY value").map((r) => r.value),
    employees: rows<{ value: string }>("SELECT DISTINCT employee AS value FROM sales_lines WHERE employee <> '' ORDER BY value").map((r) => r.value),
    groups: rows<{ value: string }>("SELECT DISTINCT product_group AS value FROM sales_lines WHERE product_group <> '' ORDER BY value").map((r) => r.value),
  };
}

export function quantile(values: number[], q: number): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const remainder = position - base;
  return sorted[base + 1] === undefined
    ? sorted[base]
    : sorted[base] + remainder * (sorted[base + 1] - sorted[base]);
}

export function sourceCoverage(db: Database.Database, table: string) {
  return db.prepare(
    `SELECT MIN(invoice_date_jalali) AS minDate, MAX(invoice_date_jalali) AS maxDate, COUNT(*) AS rows FROM ${table}`,
  ).get();
}
