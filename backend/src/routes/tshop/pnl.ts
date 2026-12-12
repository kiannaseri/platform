import { Router } from "express";
import { managementDb } from "../../db";
import { parseDashboardFilters, periodWhere } from "./query";
import { isStatementPayroll, isStatementTotalCost } from "../../analytics/pnlSummaryMetrics";
import { reconcilePnlStatement } from "../../analytics/pnlReconciliation";

export const tshopPnlRouter = Router();

interface DetailRow {
  center: string; person: string; role: string; customerName: string; productName: string;
  netSales: number; grossProfit: number; netProfit: number; qty: number;
}

tshopPnlRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const summaryFilter = periodWhere(filters);
  const summary = db.prepare(`
    SELECT item, item_key AS itemKey, category, amount_rial AS amount,
      year_jalali AS year, month_num AS month, month_seq AS monthSeq
    FROM pnl_summary ${summaryFilter.sql}
    ORDER BY month_seq, item
  `).all(summaryFilter.params) as {
    item: string; itemKey: string; category: string; amount: number; year: number; month: number; monthSeq: number;
  }[];
  const latestSeq = summary.reduce((max, row) => Math.max(max, row.monthSeq), 0);
  const latest = summary.filter((row) => row.monthSeq === latestSeq);
  const value = (key: string) => latest.filter((row) => row.itemKey === key).reduce((sum, row) => sum + row.amount, 0);
  const grossSales = value("gross_sales");
  const netSales = value("net_sales");
  const cogs = value("cogs");
  const grossProfit = value("gross_profit");
  const netProfit = value("net_profit");
  const payroll = latest.filter(row => isStatementPayroll(row.item)).reduce((sum, row) => sum + row.amount, 0);
  const totalCost = latest.filter(row => isStatementTotalCost(row.item, row.itemKey)).reduce((sum, row) => sum + row.amount, 0);
  const totalExpenses = latest.filter((row) => row.category === "هزینه").reduce((sum, row) => sum + row.amount, 0);

  const detailClauses: string[] = [];
  const detailParams: Record<string, string | number> = {};
  const add = (column: string, values: string[] | undefined, prefix: string) => {
    if (!values?.length) return;
    detailClauses.push(`${column} IN (${values.map((value, index) => {
      detailParams[`${prefix}${index}`] = value;
      return `@${prefix}${index}`;
    }).join(",")})`);
  };
  add("year_jalali", filters.years, "year");
  add("month_num", filters.months, "month");
  add("center", filters.centers, "center");
  add("person", filters.employees, "employee");
  const detailWhere = detailClauses.length ? `WHERE ${detailClauses.join(" AND ")}` : "";
  const detail = db.prepare(`
    SELECT center, person, person_role AS role, customer_name AS customerName, product_name AS productName,
      qty, net_sales AS netSales, gross_profit AS grossProfit, net_profit AS netProfit
    FROM pnl_detail ${detailWhere}
  `).all(detailParams) as DetailRow[];

  function aggregate(key: "center" | "person" | "customerName" | "productName") {
    const map = new Map<string, { name: string; netSales: number; grossProfit: number; netProfit: number; qty: number }>();
    for (const row of detail) {
      const name = row[key];
      const current = map.get(name) ?? { name, netSales: 0, grossProfit: 0, netProfit: 0, qty: 0 };
      current.netSales += row.netSales;
      current.grossProfit += row.grossProfit;
      current.netProfit += row.netProfit;
      current.qty += row.qty;
      map.set(name, current);
    }
    return [...map.values()].map((row) => ({
      ...row,
      grossMarginPct: row.netSales !== 0 ? row.grossProfit / row.netSales * 100 : 0,
      netMarginPct: row.netSales !== 0 ? row.netProfit / row.netSales * 100 : 0,
    }));
  }
  const byCenter = aggregate("center");
  const byPerson = aggregate("person");
  const byProduct = aggregate("productName");
  const byCustomer = aggregate("customerName");
  const detailQuality = db.prepare("SELECT value FROM meta WHERE key='pnl_detail_reconciliation'").get() as {value: string} | undefined;
  const detailWarnings: Array<{period: string}> = detailQuality ? JSON.parse(detailQuality.value) : [];
  const scopedDetailWarnings = detailWarnings.filter(warning => {
    const [year,month]=warning.period.split("/").map(Number);
    return (!filters.years?.length || filters.years.includes(String(year))) && (!filters.months?.length || filters.months.some(value=>Number(value)===month));
  });

  const optionRows = <T extends { value: unknown }>(query: string) =>
    (db.prepare(query).all() as T[]).map((row) => row.value).filter(Boolean);
  res.json({
    qualityWarnings: [...reconcilePnlStatement(summary),...scopedDetailWarnings],
    source: {
      summary: "سود و زیان کلی (قالب ماهانه یا جدولی)",
      detail: "سود و زیان به تفکیک بازاریاب و کالا.xlsx",
    },
    coverage: {
      summary: db.prepare("SELECT MIN(period_date) AS minDate, MAX(period_date) AS maxDate, COUNT(*) AS rows FROM pnl_summary").get(),
      detail: db.prepare("SELECT MIN(invoice_date_jalali) AS minDate, MAX(invoice_date_jalali) AS maxDate, COUNT(*) AS rows FROM pnl_detail").get(),
    },
    filters: {
      years: optionRows<{ value: number }>("SELECT DISTINCT year_jalali AS value FROM pnl_summary ORDER BY value DESC"),
      months: optionRows<{ value: number }>("SELECT DISTINCT month_num AS value FROM pnl_summary ORDER BY value"),
      centers: optionRows<{ value: string }>("SELECT DISTINCT center AS value FROM pnl_detail ORDER BY value"),
      employees: optionRows<{ value: string }>("SELECT DISTINCT person AS value FROM pnl_detail ORDER BY value"),
    },
    period: latest[0] ? { year: latest[0].year, month: latest[0].month } : null,
    kpis: {
      grossSales, netSales, cogs, grossProfit, payroll, totalExpenses, totalCost, netProfit,
      grossMarginPct: netSales !== 0 ? grossProfit / netSales * 100 : 0,
      netMarginPct: netSales !== 0 ? netProfit / netSales * 100 : 0,
      payrollToSalesPct: netSales !== 0 ? payroll / netSales * 100 : 0,
      expenseToSalesPct: netSales !== 0 ? totalExpenses / netSales * 100 : 0,
    },
    monthly: [...new Map(summary.map((row) => [row.monthSeq, {
      year: row.year, month: row.month, monthSeq: row.monthSeq,
      netSales: summary.filter((item) => item.monthSeq === row.monthSeq && item.itemKey === "net_sales").reduce((sum, item) => sum + item.amount, 0),
      grossProfit: summary.filter((item) => item.monthSeq === row.monthSeq && item.itemKey === "gross_profit").reduce((sum, item) => sum + item.amount, 0),
      netProfit: summary.filter((item) => item.monthSeq === row.monthSeq && item.itemKey === "net_profit").reduce((sum, item) => sum + item.amount, 0),
      payroll: summary.filter((item) => item.monthSeq === row.monthSeq && isStatementPayroll(item.item)).reduce((sum, item) => sum + item.amount, 0),
      expenses: summary.filter((item) => item.monthSeq === row.monthSeq && item.category === "هزینه").reduce((sum, item) => sum + item.amount, 0),
    }])).values()].sort((a, b) => a.monthSeq - b.monthSeq),
    expenseBreakdown: latest.filter((row) => row.category === "هزینه").sort((a, b) => b.amount - a.amount),
    byCenter: [...byCenter].sort((a, b) => b.netProfit - a.netProfit),
    byPerson: [...byPerson].sort((a, b) => b.netProfit - a.netProfit).slice(0, 25),
    byProductTop: [...byProduct].sort((a, b) => b.netProfit - a.netProfit).slice(0, 15),
    byProductBottom: [...byProduct].sort((a, b) => a.netProfit - b.netProfit).slice(0, 15),
    byCustomer: [...byCustomer].sort((a, b) => b.netProfit - a.netProfit).slice(0, 20),
  });
});
