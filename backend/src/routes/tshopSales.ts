import { Router } from "express";
import { managementDb } from "../db";
import { getHorecaAcquisition, type SalesPeriod } from "../analytics/horecaAcquisition";
import { getSalesScorecards, SALES_SCORE_TYPES, type SalesScoreType } from "../analytics/salesScorecards";
import {
  buildDecompositionNodes,
  parseDecompositionPath,
  type SalesAggregateRow,
  type SalesDimension,
  type SalesMetric,
} from "../analytics/tshopSales";

export const tshopSalesRouter = Router();

interface DashboardFilters {
  years: number[];
  months: number[];
  centers: string[];
  employees: string[];
  groups: string[];
}

const DIMENSION_COLUMNS: Record<SalesDimension, string> = {
  center: "center",
  group: "product_group",
  product: "product_name",
  employee: "employee",
};

function strings(value: unknown): string[] {
  const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return values.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

function filtersFrom(query: Record<string, unknown>): DashboardFilters {
  return {
    years: strings(query.years).map(Number).filter((value) => Number.isInteger(value) && value >= 1300 && value <= 1500),
    months: strings(query.months).map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 12),
    centers: strings(query.centers),
    employees: strings(query.employees),
    groups: strings(query.groups),
  };
}

function addIn(
  clauses: string[],
  params: Record<string, string | number>,
  column: string,
  values: (string | number)[],
  prefix: string,
) {
  if (!values.length) return;
  const placeholders = values.map((value, index) => {
    const key = `${prefix}${index}`;
    params[key] = value;
    return `@${key}`;
  });
  clauses.push(`${column} IN (${placeholders.join(",")})`);
}

function whereFor(filters: DashboardFilters, path = parseDecompositionPath(undefined)) {
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  addIn(clauses, params, "year_jalali", filters.years, "year");
  addIn(clauses, params, "month_num", filters.months, "month");
  addIn(clauses, params, "center", filters.centers, "center");
  addIn(clauses, params, "employee", filters.employees, "employee");
  addIn(clauses, params, "product_group", filters.groups, "group");
  path.forEach((item, index) => {
    const key = `path${index}`;
    clauses.push(`COALESCE(NULLIF(TRIM(${DIMENSION_COLUMNS[item.dimension]}), ''), 'نامشخص') = @${key}`);
    params[key] = item.value;
  });
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

function aggregate(db: ReturnType<typeof managementDb>, where: string, params: Record<string, string | number>, column: string, limit?: number) {
  const safeLimit = limit ? `LIMIT ${Math.max(1, Math.min(Math.trunc(limit), 100))}` : "";
  return db.prepare(`SELECT COALESCE(NULLIF(TRIM(${column}), ''), 'نامشخص') AS name,
      SUM(net_amount) AS amount, SUM(qty) AS qty
    FROM sales_lines ${where}
    GROUP BY COALESCE(NULLIF(TRIM(${column}), ''), 'نامشخص')
    ORDER BY amount DESC ${safeLimit}`).all(params) as SalesAggregateRow[];
}

function growth(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function selectedPeriod(year: unknown, month: unknown): SalesPeriod | undefined {
  if (year === undefined && month === undefined) return;
  if (typeof year !== "string" || typeof month !== "string") throw new Error("سال و ماه را مشخص کنید.");
  const y = Number(year), m = Number(month);
  if (!Number.isInteger(y) || y < 1300 || y > 1500 || !Number.isInteger(m) || m < 1 || m > 12) {
    throw new Error("سال یا ماه انتخاب‌شده معتبر نیست.");
  }
  return { year: y, month: m };
}

tshopSalesRouter.get("/scorecards", (req, res) => {
  const type = req.query.type ?? "visitor";
  if (!SALES_SCORE_TYPES.includes(type as SalesScoreType)) return res.status(400).json({ error: "نوع کارنامه معتبر نیست." });
  let period: SalesPeriod | undefined;
  try { period = selectedPeriod(req.query.year, req.query.month); }
  catch (error) { return res.status(400).json({ error: (error as Error).message }); }
  return res.json(getSalesScorecards(managementDb(), { type: type as SalesScoreType, period, groups: strings(req.query.groups) }));
});

tshopSalesRouter.get("/horeca-acquisition", (req, res) => {
  let period: SalesPeriod | undefined;
  try { period = selectedPeriod(req.query.year, req.query.month); }
  catch (error) { return res.status(400).json({ error: (error as Error).message }); }
  const { fromDay, toDay } = req.query;
  const days = [fromDay, toDay].map(value => value === undefined ? undefined : typeof value === "string" ? Number(value) : NaN);
  if (days.some(value => value !== undefined && (!Number.isInteger(value) || value < 1 || value > 31)) || (days[0] ?? 1) > (days[1] ?? 31)) {
    return res.status(400).json({ error: "بازهٔ روز باید بین ۱ و ۳۱ باشد." });
  }
  return res.json(getHorecaAcquisition(managementDb(), { period, employees: strings(req.query.employees), fromDay: days[0], toDay: days[1] }));
});

tshopSalesRouter.get("/dashboard", (req, res) => {
  const db = managementDb();
  const filters = filtersFrom(req.query as Record<string, unknown>);
  const { sql: where, params } = whereFor(filters);

  const totals = db.prepare(`SELECT SUM(net_amount) AS amount, SUM(qty) AS qty,
      COUNT(DISTINCT invoice_key) AS invoices, COUNT(DISTINCT customer_code) AS customers
    FROM sales_lines ${where}`).get(params) as { amount: number | null; qty: number | null; invoices: number; customers: number };
  const amount = totals.amount ?? 0;
  const qty = totals.qty ?? 0;

  const trend = db.prepare(`SELECT year_jalali AS year, month_num AS month,
      SUM(net_amount) AS amount, SUM(qty) AS qty, COUNT(DISTINCT invoice_key) AS invoices
    FROM sales_lines ${where}
    GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num`).all(params) as {
      year: number; month: number; amount: number; qty: number; invoices: number;
    }[];
  const latest = trend.at(-1) ?? null;
  const previous = trend.at(-2) ?? null;

  let daily: { date: string; amount: number; qty: number }[] = [];
  if (latest) {
    const latestClause = `${where ? `${where} AND` : "WHERE"} year_jalali = @latestYear AND month_num = @latestMonth`;
    daily = db.prepare(`SELECT invoice_date_jalali AS date, SUM(net_amount) AS amount, SUM(qty) AS qty
      FROM sales_lines ${latestClause}
      GROUP BY invoice_date_jalali ORDER BY invoice_date_jalali`).all({
        ...params, latestYear: latest.year, latestMonth: latest.month,
      }) as { date: string; amount: number; qty: number }[];
  }

  const centers = aggregate(db, where, params, "center");
  const employees = aggregate(db, where, params, "employee");
  const productGroups = aggregate(db, where, params, "product_group");
  const products = aggregate(db, where, params, "product_name", 50);
  const customers = aggregate(db, where, params, "customer_name", 15);
  const topFiveCustomerAmount = customers.slice(0, 5).reduce((sum, row) => sum + row.amount, 0);

  const optionRows = (column: string) => (db.prepare(`SELECT DISTINCT ${column} AS value FROM sales_lines
    WHERE ${column} IS NOT NULL AND TRIM(${column}) <> '' ORDER BY ${column}`).all() as { value: string }[]).map((row) => row.value);
  const years = (db.prepare("SELECT DISTINCT year_jalali AS value FROM sales_lines ORDER BY year_jalali").all() as { value: number }[]).map((row) => row.value);
  const months = (db.prepare("SELECT DISTINCT month_num AS value FROM sales_lines ORDER BY month_num").all() as { value: number }[]).map((row) => row.value);

  res.json({
    source: "گزارش کل فروش یکپارچه.xlsx / sales_lines",
    filters: { years, months, centers: optionRows("center"), employees: optionRows("employee"), groups: optionRows("product_group") },
    period: latest ? { year: latest.year, month: latest.month } : null,
    kpis: {
      amount, qty, invoices: totals.invoices, customers: totals.customers,
      averageInvoiceAmount: totals.invoices ? amount / totals.invoices : 0,
      averageInvoiceQty: totals.invoices ? qty / totals.invoices : 0,
      latestAmountGrowthPct: latest && previous ? growth(latest.amount, previous.amount) : null,
      latestQtyGrowthPct: latest && previous ? growth(latest.qty, previous.qty) : null,
      topFiveCustomerSharePct: amount > 0 ? (topFiveCustomerAmount / amount) * 100 : 0,
      topCenter: centers[0] ?? null,
      topProduct: products[0] ?? null,
    },
    trend, daily, centers, employees, productGroups, products, customers,
  });
});

tshopSalesRouter.get("/decomposition", (req, res) => {
  try {
    const db = managementDb();
    const filters = filtersFrom(req.query as Record<string, unknown>);
    const metric: SalesMetric = req.query.metric === "rial" ? "rial" : "quantity";
    const dimension = req.query.dimension;
    if (typeof dimension !== "string" || !(dimension in DIMENSION_COLUMNS)) {
      return res.status(400).json({ error: "بعد تحلیل نامعتبر است" });
    }
    const path = parseDecompositionPath(req.query.path);
    if (path.some((item) => item.dimension === dimension)) {
      return res.status(400).json({ error: "بعد تحلیل تکراری است" });
    }
    const { sql: where, params } = whereFor(filters, path);
    const rows = aggregate(db, where, params, DIMENSION_COLUMNS[dimension as SalesDimension]);
    res.json({ dimension, path, ...buildDecompositionNodes(rows, metric, 10) });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "درخواست تحلیل نامعتبر است" });
  }
});
