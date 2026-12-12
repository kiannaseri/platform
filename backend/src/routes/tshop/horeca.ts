import { Router } from "express";
import { managementDb } from "../../db";
import { classifyHorecaStatus } from "../../analytics/tshopInsights";
import { jalaliStrToJdn } from "../../lib/jalali";
import { filterOptions, parseDashboardFilters, salesWhere } from "./query";

export const tshopHorecaRouter = Router();

tshopHorecaRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const { sql, params } = salesWhere(filters, ["center = 'هورکا'"]);
  const latestDate = (db.prepare("SELECT MAX(invoice_date_jalali) AS value FROM sales_lines WHERE center = 'هورکا'").get() as { value: string }).value;
  const latestJdn = jalaliStrToJdn(latestDate) ?? 0;

  const customers = db.prepare(`
    SELECT customer_code AS customerCode, MAX(customer_name) AS customerName,
      MIN(invoice_date_jalali) AS firstPurchase, MAX(invoice_date_jalali) AS lastPurchase,
      COUNT(DISTINCT invoice_key) AS invoices, SUM(net_amount) AS netSales, SUM(qty) AS quantity
    FROM sales_lines ${sql}
    GROUP BY customer_code
    ORDER BY netSales DESC
  `).all(params) as {
    customerCode: string; customerName: string; firstPurchase: string; lastPurchase: string;
    invoices: number; netSales: number; quantity: number;
  }[];

  const enriched = customers.map((customer) => {
    const lastJdn = jalaliStrToJdn(customer.lastPurchase) ?? latestJdn;
    const daysSinceLastPurchase = Math.max(0, latestJdn - lastJdn);
    const status = classifyHorecaStatus(customer.customerName, daysSinceLastPurchase);
    return { ...customer, daysSinceLastPurchase, status };
  });
  const netSales = enriched.reduce((sum, customer) => sum + customer.netSales, 0);
  const invoices = enriched.reduce((sum, customer) => sum + customer.invoices, 0);
  const statusOrder = ["فعال", "غیرفعال", "پایان کار"] as const;
  const statuses = statusOrder.map((status) => ({
    status,
    customers: enriched.filter((customer) => customer.status === status).length,
    netSales: enriched.filter((customer) => customer.status === status).reduce((sum, customer) => sum + customer.netSales, 0),
  }));

  const trend = db.prepare(`
    SELECT year_jalali AS year, month_num AS month, SUM(net_amount) AS netSales, SUM(qty) AS quantity,
      COUNT(DISTINCT invoice_key) AS invoices, COUNT(DISTINCT customer_code) AS customers
    FROM sales_lines ${sql}
    GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num
  `).all(params);

  res.json({
    source: "گزارش کل فروش یکپارچه.xlsx / گزارش فروش / مرکز هورکا",
    coverage: { minDate: (db.prepare("SELECT MIN(invoice_date_jalali) AS v FROM sales_lines WHERE center='هورکا'").get() as any).v, maxDate: latestDate },
    filters: filterOptions(db),
    kpis: {
      customers: enriched.length,
      activeCustomers: statuses[0].customers,
      inactiveCustomers: statuses[1].customers,
      endedCustomers: statuses[2].customers,
      netSales,
      invoices,
      averageOrderValue: invoices > 0 ? netSales / invoices : 0,
      repeatPurchaseRatePct: enriched.length ? enriched.filter((customer) => customer.invoices >= 2).length / enriched.length * 100 : 0,
    },
    statuses,
    trend,
    topCustomers: enriched.slice(0, 15),
    actionList: enriched
      .filter((customer) => customer.status !== "فعال")
      .sort((a, b) => b.netSales - a.netSales || b.daysSinceLastPurchase - a.daysSinceLastPurchase)
      .slice(0, 30),
    customers: enriched,
  });
});
