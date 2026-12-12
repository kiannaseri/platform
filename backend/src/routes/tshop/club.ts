import { Router } from "express";
import { managementDb } from "../../db";
import { loyaltyTier, scoreLrfm, type LrfmThresholds } from "../../analytics/tshopInsights";
import { parseDashboardFilters, quantile } from "./query";

export const tshopClubRouter = Router();

interface ClubLine {
  center: string; cashier: string; customerCode: string; customerName: string; birthDate: string; mobile: string;
  invoiceKey: string; date: string; year: number; month: number; productCode: string; productName: string;
  qty: number; netSales: number; creditEarned: number; creditUsed: number; pointsEarned: number; pointsUsed: number;
  recencyDays: number; frequency: number; monetaryValue: number; relationshipLengthDays: number;
}

tshopClubRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  const add = (column: string, values: string[] | undefined, prefix: string) => {
    if (!values?.length) return;
    clauses.push(`${column} IN (${values.map((value, index) => {
      params[`${prefix}${index}`] = value;
      return `@${prefix}${index}`;
    }).join(",")})`);
  };
  add("year_jalali", filters.years, "year");
  add("month_num", filters.months, "month");
  add("center", filters.centers, "center");
  add("cashier", filters.employees, "employee");
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const lines = db.prepare(`
    SELECT center, cashier, customer_code AS customerCode, customer_name AS customerName,
      birth_date_jalali AS birthDate, mobile, invoice_key AS invoiceKey, invoice_date_jalali AS date,
      year_jalali AS year, month_num AS month, product_code AS productCode, product_name AS productName,
      qty, net_sales AS netSales, credit_earned AS creditEarned, credit_used AS creditUsed,
      points_earned AS pointsEarned, points_used AS pointsUsed, recency_days AS recencyDays,
      frequency, monetary_value AS monetaryValue, relationship_length_days AS relationshipLengthDays
    FROM club_lines ${where}
  `).all(params) as ClubLine[];

  const snapshots = new Map<string, ClubLine & { centers: Set<string>; invoices: Set<string> }>();
  const invoiceTotals = new Map<string, { invoiceKey: string; customerCode: string; year: number; month: number; netSales: number }>();
  const productMap = new Map<string, { name: string; quantity: number; netSales: number }>();
  for (const line of lines) {
    const current = snapshots.get(line.customerCode);
    if (!current || line.date >= current.date) {
      snapshots.set(line.customerCode, {
        ...line,
        centers: current?.centers ?? new Set<string>(),
        invoices: current?.invoices ?? new Set<string>(),
      });
    }
    const snapshot = snapshots.get(line.customerCode)!;
    snapshot.centers.add(line.center);
    snapshot.invoices.add(line.invoiceKey);
    const invoice = invoiceTotals.get(line.invoiceKey) ?? {
      invoiceKey: line.invoiceKey, customerCode: line.customerCode, year: line.year, month: line.month, netSales: 0,
    };
    invoice.netSales += line.netSales;
    invoiceTotals.set(line.invoiceKey, invoice);
    const product = productMap.get(line.productCode) ?? { name: line.productName, quantity: 0, netSales: 0 };
    product.quantity += line.qty;
    product.netSales += line.netSales;
    productMap.set(line.productCode, product);
  }

  const values = [...snapshots.values()];
  const thresholds: LrfmThresholds = {
    recency: [.2, .4, .6, .8].map((q) => quantile(values.map((row) => row.recencyDays), q)) as LrfmThresholds["recency"],
    frequency: [.2, .4, .6, .8].map((q) => quantile(values.map((row) => row.frequency), q)) as LrfmThresholds["frequency"],
    monetary: [.2, .4, .6, .8].map((q) => quantile(values.map((row) => row.monetaryValue), q)) as LrfmThresholds["monetary"],
    length: [.2, .4, .6, .8].map((q) => quantile(values.map((row) => row.relationshipLengthDays), q)) as LrfmThresholds["length"],
  };
  const customers = values.map((row) => {
    const tier = loyaltyTier(row.pointsEarned);
    const lrfm = scoreLrfm({
      recencyDays: row.recencyDays, frequency: row.frequency,
      monetary: row.monetaryValue, lengthDays: row.relationshipLengthDays,
    }, thresholds);
    return {
      customerCode: row.customerCode, customerName: row.customerName, center: row.center, cashier: row.cashier,
      mobile: row.mobile, birthDate: row.birthDate, recencyDays: row.recencyDays, frequency: row.frequency,
      monetaryValue: row.monetaryValue, relationshipLengthDays: row.relationshipLengthDays,
      creditEarned: row.creditEarned, creditUsed: row.creditUsed, creditBalance: row.creditEarned - row.creditUsed,
      pointsEarned: row.pointsEarned, pointsUsed: row.pointsUsed, pointsBalance: row.pointsEarned - row.pointsUsed,
      tier, lrfm, invoiceCount: row.invoices.size, storeCount: row.centers.size,
    };
  }).sort((a, b) => b.monetaryValue - a.monetaryValue);

  const totalSales = lines.reduce((sum, line) => sum + line.netSales, 0);
  const invoices = [...invoiceTotals.values()];
  const monthlyMap = new Map<string, { year: number; month: number; netSales: number; invoices: number; customers: Set<string> }>();
  for (const invoice of invoices) {
    const key = `${invoice.year}/${invoice.month}`;
    const current = monthlyMap.get(key) ?? { year: invoice.year, month: invoice.month, netSales: 0, invoices: 0, customers: new Set<string>() };
    current.netSales += invoice.netSales;
    current.invoices += 1;
    current.customers.add(invoice.customerCode);
    monthlyMap.set(key, current);
  }
  const tiers = ["Bronze Tea", "Silver Tea", "Golden Tea"].map((tier) => {
    const members = customers.filter((customer) => customer.tier === tier);
    return {
      tier,
      customers: members.length,
      averageSpend: members.length ? members.reduce((sum, customer) => sum + customer.monetaryValue, 0) / members.length : 0,
      averageRelationshipDays: members.length ? members.reduce((sum, customer) => sum + customer.relationshipLengthDays, 0) / members.length : 0,
    };
  });
  const segmentMap = new Map<string, { segment: string; customers: number; monetaryValue: number }>();
  for (const customer of customers) {
    const current = segmentMap.get(customer.lrfm.segment) ?? { segment: customer.lrfm.segment, customers: 0, monetaryValue: 0 };
    current.customers += 1;
    current.monetaryValue += customer.monetaryValue;
    segmentMap.set(customer.lrfm.segment, current);
  }

  const optionRows = <T extends { value: unknown }>(query: string) =>
    (db.prepare(query).all() as T[]).map((row) => row.value).filter(Boolean);
  res.json({
    source: "گزارش باشگاه مشتریان.xlsx",
    coverage: db.prepare("SELECT MIN(invoice_date_jalali) AS minDate, MAX(invoice_date_jalali) AS maxDate, COUNT(*) AS rows FROM club_lines").get(),
    filters: {
      years: optionRows<{ value: number }>("SELECT DISTINCT year_jalali AS value FROM club_lines ORDER BY value DESC"),
      months: optionRows<{ value: number }>("SELECT DISTINCT month_num AS value FROM club_lines ORDER BY value"),
      centers: optionRows<{ value: string }>("SELECT DISTINCT center AS value FROM club_lines ORDER BY value"),
      employees: optionRows<{ value: string }>("SELECT DISTINCT cashier AS value FROM club_lines ORDER BY value"),
    },
    kpis: {
      totalSales,
      customers: customers.length,
      invoices: invoices.length,
      averageOrderValue: invoices.length ? totalSales / invoices.length : 0,
      repeatPurchaseRatePct: customers.length ? customers.filter((customer) => customer.invoiceCount >= 2).length / customers.length * 100 : 0,
      retentionRatePct: customers.length ? customers.filter((customer) => customer.recencyDays <= 60).length / customers.length * 100 : 0,
      churnRatePct: customers.length ? customers.filter((customer) => customer.recencyDays > 60).length / customers.length * 100 : 0,
      oneTimeCustomerRatePct: customers.length ? customers.filter((customer) => customer.invoiceCount === 1).length / customers.length * 100 : 0,
      goldenSharePct: customers.length ? customers.filter((customer) => customer.tier === "Golden Tea").length / customers.length * 100 : 0,
      creditBalance: customers.reduce((sum, customer) => sum + customer.creditBalance, 0),
      pointsBalance: customers.reduce((sum, customer) => sum + customer.pointsBalance, 0),
      multiStoreCustomers: customers.filter((customer) => customer.storeCount >= 2).length,
      averageRelationshipDays: customers.length ? customers.reduce((sum, customer) => sum + customer.relationshipLengthDays, 0) / customers.length : 0,
    },
    tiers,
    monthly: [...monthlyMap.values()].sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).map((row) => ({
      year: row.year, month: row.month, netSales: row.netSales, invoices: row.invoices, customers: row.customers.size,
    })),
    byStore: [...new Set(lines.map((line) => line.center))].map((center) => ({
      center,
      netSales: lines.filter((line) => line.center === center).reduce((sum, line) => sum + line.netSales, 0),
      customers: new Set(lines.filter((line) => line.center === center).map((line) => line.customerCode)).size,
    })).sort((a, b) => b.netSales - a.netSales),
    topProducts: [...productMap.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 15),
    lrfmSegments: [...segmentMap.values()].sort((a, b) => b.customers - a.customers),
    relationshipGroups: [
      { label: "تا ۳۰ روز", customers: customers.filter((c) => c.relationshipLengthDays <= 30).length },
      { label: "۳۱ تا ۹۰ روز", customers: customers.filter((c) => c.relationshipLengthDays > 30 && c.relationshipLengthDays <= 90).length },
      { label: "بیش از ۹۰ روز", customers: customers.filter((c) => c.relationshipLengthDays > 90).length },
    ],
    rankingFunnel: {
      total: customers.length,
      bronzeOrHigher: customers.length,
      silverOrHigher: customers.filter((c) => c.tier !== "Bronze Tea").length,
      golden: customers.filter((c) => c.tier === "Golden Tea").length,
    },
    engagementFunnel: {
      total: customers.length,
      twoInvoices: customers.filter((c) => c.invoiceCount >= 2).length,
      fiveInvoices: customers.filter((c) => c.invoiceCount >= 5).length,
      golden: customers.filter((c) => c.tier === "Golden Tea").length,
    },
    customers: customers.slice(0, 100),
  });
});
