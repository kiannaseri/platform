import { Router } from "express";
import { managementDb } from "../../db";
import { growthPct } from "../../analytics/tshopManagement";
import { filterOptions, parseDashboardFilters, salesWhere } from "./query";

export const tshopEcommerceRouter = Router();

tshopEcommerceRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const { sql, params } = salesWhere(filters, ["center = 'e-commerce'"]);
  const totals = db.prepare(`
    SELECT SUM(net_amount) AS netSales, SUM(qty) AS quantity,
      COUNT(DISTINCT invoice_key) AS invoices, COUNT(DISTINCT customer_code) AS customers
    FROM sales_lines ${sql}
  `).get(params) as { netSales: number | null; quantity: number | null; invoices: number; customers: number };
  const netSales = totals.netSales ?? 0;

  const trend = db.prepare(`
    SELECT year_jalali AS year, month_num AS month, SUM(net_amount) AS netSales, SUM(qty) AS quantity,
      COUNT(DISTINCT invoice_key) AS invoices, COUNT(DISTINCT customer_code) AS customers
    FROM sales_lines ${sql}
    GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num
  `).all(params) as { year: number; month: number; netSales: number; quantity: number; invoices: number; customers: number }[];
  const latest = trend.at(-1);
  const previous = trend.at(-2);

  const customerInvoices = db.prepare(`
    SELECT customer_code AS customerCode, MAX(customer_name) AS customerName,
      COUNT(DISTINCT invoice_key) AS invoices, SUM(net_amount) AS netSales
    FROM sales_lines ${sql}
    GROUP BY customer_code ORDER BY netSales DESC
  `).all(params) as { customerCode: string; customerName: string; invoices: number; netSales: number }[];

  const baskets = db.prepare(`
    SELECT invoice_key AS invoiceKey, SUM(qty) AS itemQty, SUM(net_amount) AS netSales,
      COUNT(DISTINCT product_code) AS products
    FROM sales_lines ${sql} GROUP BY invoice_key
  `).all(params) as { invoiceKey: string; itemQty: number; netSales: number; products: number }[];

  const firstPeriods = new Map(
    (db.prepare(`
      SELECT customer_code AS customerCode, MIN(year_jalali * 100 + month_num) AS firstPeriod
      FROM sales_lines WHERE center = 'e-commerce' GROUP BY customer_code
    `).all() as { customerCode: string; firstPeriod: number }[]).map((row) => [row.customerCode, row.firstPeriod]),
  );
  const acquisition = trend.map((period) => {
    const periodKey = period.year * 100 + period.month;
    const periodCustomers = db.prepare(`
      SELECT DISTINCT customer_code AS customerCode FROM sales_lines
      WHERE center = 'e-commerce' AND year_jalali = ? AND month_num = ?
    `).all(period.year, period.month) as { customerCode: string }[];
    const newCustomers = periodCustomers.filter((row) => firstPeriods.get(row.customerCode) === periodKey).length;
    return { year: period.year, month: period.month, newCustomers, returningCustomers: periodCustomers.length - newCustomers };
  });

  res.json({
    source: "گزارش کل فروش یکپارچه.xlsx / گزارش فروش / مرکز e-commerce",
    coverage: db.prepare("SELECT MIN(invoice_date_jalali) AS minDate, MAX(invoice_date_jalali) AS maxDate, COUNT(*) AS rows FROM sales_lines WHERE center='e-commerce'").get(),
    filters: filterOptions(db),
    kpis: {
      netSales,
      quantity: totals.quantity ?? 0,
      invoices: totals.invoices,
      customers: totals.customers,
      averageOrderValue: totals.invoices ? netSales / totals.invoices : 0,
      averageItemsPerOrder: totals.invoices ? (totals.quantity ?? 0) / totals.invoices : 0,
      repeatPurchaseRatePct: customerInvoices.length ? customerInvoices.filter((row) => row.invoices >= 2).length / customerInvoices.length * 100 : 0,
      latestSalesGrowthPct: latest && previous ? growthPct(latest.netSales, previous.netSales) : null,
      multiProductOrderRatePct: baskets.length ? baskets.filter((row) => row.products >= 2).length / baskets.length * 100 : 0,
    },
    trend,
    acquisition,
    byGroup: db.prepare(`
      SELECT product_group AS name, SUM(net_amount) AS netSales, SUM(qty) AS quantity
      FROM sales_lines ${sql} GROUP BY product_group ORDER BY netSales DESC
    `).all(params),
    topProducts: db.prepare(`
      SELECT product_name AS name, SUM(net_amount) AS netSales, SUM(qty) AS quantity,
        COUNT(DISTINCT invoice_key) AS invoices
      FROM sales_lines ${sql} GROUP BY product_code ORDER BY netSales DESC LIMIT 20
    `).all(params),
    byEmployee: db.prepare(`
      SELECT employee AS name, SUM(net_amount) AS netSales, SUM(qty) AS quantity,
        COUNT(DISTINCT invoice_key) AS invoices
      FROM sales_lines ${sql} GROUP BY employee ORDER BY netSales DESC
    `).all(params),
    topCustomers: customerInvoices.slice(0, 20),
    basketBands: [
      { label: "۱ قلم", orders: baskets.filter((row) => row.itemQty <= 1).length },
      { label: "۲ تا ۳ قلم", orders: baskets.filter((row) => row.itemQty > 1 && row.itemQty <= 3).length },
      { label: "۴ تا ۵ قلم", orders: baskets.filter((row) => row.itemQty > 3 && row.itemQty <= 5).length },
      { label: "بیش از ۵ قلم", orders: baskets.filter((row) => row.itemQty > 5).length },
    ],
  });
});
