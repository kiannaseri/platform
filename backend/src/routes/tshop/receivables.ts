import { Router } from "express";
import { managementDb } from "../../db";
import { debtAgeBucket } from "../../analytics/tshopInsights";
import { parseDashboardFilters, periodWhere } from "./query";

export const tshopReceivablesRouter = Router();

tshopReceivablesRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const period = periodWhere(filters);
  const clauses = period.sql ? [period.sql.replace(/^WHERE /, "")] : [];
  const params = { ...period.params };
  if (filters.employees?.length) {
    const names = filters.employees.map((visitor, index) => {
      const key = `visitor${index}`;
      params[key] = visitor;
      return `@${key}`;
    });
    clauses.push(`visitor IN (${names.join(",")})`);
  }
  const sql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db.prepare(`
    SELECT customer_code AS customerCode, customer_name AS customerName,
      COALESCE(NULLIF(customer_group,''),'بدون گروه') AS customerGroup,
      invoice_no AS invoiceNo, invoice_date_jalali AS invoiceDate,
      invoice_net_amount AS invoiceNet, amount_paid AS paid, amount_unpaid AS unpaid,
      debt_age_days AS debtAgeDays, collection_delay_days AS delayDays,
      COALESCE(NULLIF(visitor,''),'نامشخص') AS visitor,
      COALESCE(NULLIF(settlement_method,''),'نامشخص') AS settlementMethod,
      invoice_kind AS invoiceKind
    FROM receivables ${sql}
  `).all(params) as {
    customerCode: string; customerName: string; customerGroup: string; invoiceNo: string; invoiceDate: string;
    invoiceNet: number; paid: number; unpaid: number; debtAgeDays: number; delayDays: number;
    visitor: string; settlementMethod: string; invoiceKind: string;
  }[];

  const totalUnpaid = rows.reduce((sum, row) => sum + row.unpaid, 0);
  const totalPaid = rows.reduce((sum, row) => sum + row.paid, 0);
  const totalNet = rows.reduce((sum, row) => sum + row.invoiceNet, 0);
  const weightedDebtAgeDays = totalUnpaid
    ? rows.reduce((sum, row) => sum + row.debtAgeDays * row.unpaid, 0) / totalUnpaid
    : 0;
  const overdue = rows.filter((row) => row.delayDays > 0);
  const overdueAmount = overdue.reduce((sum, row) => sum + row.unpaid, 0);

  function aggregate(key: "visitor" | "customerGroup" | "settlementMethod") {
    const map = new Map<string, { name: string; unpaid: number; paid: number; invoiceNet: number; invoices: number }>();
    for (const row of rows) {
      const name = row[key];
      const current = map.get(name) ?? { name, unpaid: 0, paid: 0, invoiceNet: 0, invoices: 0 };
      current.unpaid += row.unpaid;
      current.paid += row.paid;
      current.invoiceNet += row.invoiceNet;
      current.invoices += 1;
      map.set(name, current);
    }
    return [...map.values()].sort((a, b) => b.unpaid - a.unpaid);
  }

  const customers = new Map<string, {
    customerCode: string; customerName: string; unpaid: number; paid: number; invoiceNet: number;
    maxDebtAgeDays: number; maxDelayDays: number; invoices: number; visitor: string;
  }>();
  for (const row of rows) {
    const current = customers.get(row.customerCode) ?? {
      customerCode: row.customerCode, customerName: row.customerName, unpaid: 0, paid: 0, invoiceNet: 0,
      maxDebtAgeDays: 0, maxDelayDays: 0, invoices: 0, visitor: row.visitor,
    };
    current.unpaid += row.unpaid;
    current.paid += row.paid;
    current.invoiceNet += row.invoiceNet;
    current.maxDebtAgeDays = Math.max(current.maxDebtAgeDays, row.debtAgeDays);
    current.maxDelayDays = Math.max(current.maxDelayDays, row.delayDays);
    current.invoices += 1;
    customers.set(row.customerCode, current);
  }
  const customerRows = [...customers.values()].sort((a, b) => b.unpaid - a.unpaid);
  const topFiveAmount = customerRows.slice(0, 5).reduce((sum, row) => sum + row.unpaid, 0);

  const ageMap = new Map<string, { bucket: string; unpaid: number; invoices: number }>();
  for (const row of rows) {
    const bucket = debtAgeBucket(row.debtAgeDays);
    const current = ageMap.get(bucket) ?? { bucket, unpaid: 0, invoices: 0 };
    current.unpaid += row.unpaid;
    current.invoices += 1;
    ageMap.set(bucket, current);
  }
  const ageOrder = ["تا ۱۵ روز", "۱۶ تا ۳۰ روز", "۳۱ تا ۶۰ روز", "۶۱ تا ۹۰ روز", "بیش از ۹۰ روز"];

  const filterRows = <T extends { value: unknown }>(query: string) =>
    (db.prepare(query).all() as T[]).map((row) => row.value).filter(Boolean);

  res.json({
    source: "مانده مطالبات مهرثمین.xlsx",
    coverage: db.prepare("SELECT MIN(invoice_date_jalali) AS minDate, MAX(invoice_date_jalali) AS maxDate, COUNT(*) AS rows FROM receivables").get(),
    filters: {
      years: filterRows<{ value: number }>("SELECT DISTINCT year_jalali AS value FROM receivables ORDER BY value DESC"),
      months: filterRows<{ value: number }>("SELECT DISTINCT month_num AS value FROM receivables ORDER BY value"),
      visitors: filterRows<{ value: string }>("SELECT DISTINCT visitor AS value FROM receivables WHERE visitor <> '' ORDER BY value"),
    },
    kpis: {
      totalUnpaid,
      collectionRatePct: totalNet > 0 ? totalPaid / totalNet * 100 : 0,
      debtorCustomers: customerRows.length,
      weightedDebtAgeDays,
      overdueAmount,
      overdueSharePct: totalUnpaid > 0 ? overdueAmount / totalUnpaid * 100 : 0,
      highRiskCustomers: customerRows.filter((row) => row.maxDebtAgeDays > 60).length,
      topFiveConcentrationPct: totalUnpaid > 0 ? topFiveAmount / totalUnpaid * 100 : 0,
    },
    ageBuckets: ageOrder.map((bucket) => ageMap.get(bucket) ?? { bucket, unpaid: 0, invoices: 0 }),
    byVisitor: aggregate("visitor"),
    byCustomerGroup: aggregate("customerGroup"),
    bySettlement: aggregate("settlementMethod"),
    topCustomers: customerRows.slice(0, 20),
    actionList: customerRows
      .map((row) => ({ ...row, riskScore: row.unpaid * (1 + row.maxDebtAgeDays / 90) }))
      .sort((a, b) => b.riskScore - a.riskScore)
      .slice(0, 30),
  });
});
