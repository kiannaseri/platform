import { Router } from "express";
import { managementDb } from "../../db";
import { filterOptions, parseDashboardFilters, salesWhere } from "./query";

export const tshopBasketRouter = Router();

tshopBasketRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const { sql, params } = salesWhere(filters);
  const productFilter = salesWhere(filters, ["product_code <> ''"]);
  const groupFilter = salesWhere(filters, ["product_group <> ''"]);

  const invoiceRows = db.prepare(`
    SELECT invoice_key AS invoiceKey, MIN(customer_code) AS customerCode,
      SUM(net_amount) AS netSales, SUM(qty) AS itemQty,
      COUNT(DISTINCT product_code) AS distinctProducts,
      COUNT(DISTINCT product_group) AS distinctGroups,
      MIN(year_jalali) AS year, MIN(month_num) AS month
    FROM sales_lines ${sql}
    GROUP BY invoice_key
  `).all(params) as {
    invoiceKey: string; customerCode: string; netSales: number; itemQty: number;
    distinctProducts: number; distinctGroups: number; year: number; month: number;
  }[];

  const totalSales = invoiceRows.reduce((sum, row) => sum + row.netSales, 0);
  const totalItems = invoiceRows.reduce((sum, row) => sum + row.itemQty, 0);
  const multiProduct = invoiceRows.filter((row) => row.distinctProducts >= 2).length;
  const crossGroup = invoiceRows.filter((row) => row.distinctGroups >= 2).length;
  const basketBands = [
    { label: "۱ قلم", min: 0, max: 1 },
    { label: "۲ تا ۳ قلم", min: 1, max: 3 },
    { label: "۴ تا ۵ قلم", min: 3, max: 5 },
    { label: "بیش از ۵ قلم", min: 5, max: Number.POSITIVE_INFINITY },
  ].map((band) => ({
    label: band.label,
    invoices: invoiceRows.filter((row) => row.itemQty > band.min && row.itemQty <= band.max).length,
  }));

  const monthly = new Map<string, { year: number; month: number; sales: number; items: number; invoices: number }>();
  for (const row of invoiceRows) {
    const key = `${row.year}/${row.month}`;
    const current = monthly.get(key) ?? { year: row.year, month: row.month, sales: 0, items: 0, invoices: 0 };
    current.sales += row.netSales;
    current.items += row.itemQty;
    current.invoices += 1;
    monthly.set(key, current);
  }

  const productPairs = db.prepare(`
    WITH products AS (
      SELECT DISTINCT invoice_key, product_code, product_name
      FROM sales_lines ${productFilter.sql}
    )
    SELECT a.product_name AS firstProduct, b.product_name AS secondProduct,
      COUNT(DISTINCT a.invoice_key) AS invoices
    FROM products a
    JOIN products b ON a.invoice_key = b.invoice_key AND a.product_code < b.product_code
    GROUP BY a.product_code, b.product_code
    ORDER BY invoices DESC
    LIMIT 15
  `).all(productFilter.params);

  const groupPairs = db.prepare(`
    WITH groups_in_basket AS (
      SELECT DISTINCT invoice_key, product_group
      FROM sales_lines ${groupFilter.sql}
    )
    SELECT a.product_group AS firstGroup, b.product_group AS secondGroup,
      COUNT(DISTINCT a.invoice_key) AS invoices
    FROM groups_in_basket a
    JOIN groups_in_basket b ON a.invoice_key = b.invoice_key AND a.product_group < b.product_group
    GROUP BY a.product_group, b.product_group
    ORDER BY invoices DESC
    LIMIT 15
  `).all(groupFilter.params);

  res.json({
    source: "گزارش کل فروش یکپارچه.xlsx / گزارش فروش",
    filters: filterOptions(db),
    kpis: {
      invoices: invoiceRows.length,
      totalSales,
      totalItems,
      averageOrderValue: invoiceRows.length ? totalSales / invoiceRows.length : 0,
      averageItemsPerInvoice: invoiceRows.length ? totalItems / invoiceRows.length : 0,
      multiProductBasketRatePct: invoiceRows.length ? multiProduct / invoiceRows.length * 100 : 0,
      crossGroupBasketRatePct: invoiceRows.length ? crossGroup / invoiceRows.length * 100 : 0,
    },
    monthly: [...monthly.values()].sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).map((row) => ({
      ...row,
      averageOrderValue: row.invoices ? row.sales / row.invoices : 0,
      averageItemsPerInvoice: row.invoices ? row.items / row.invoices : 0,
    })),
    basketBands,
    groupMix: db.prepare(`
      SELECT product_group AS name, SUM(qty) AS quantity, SUM(net_amount) AS netSales
      FROM sales_lines ${sql} GROUP BY product_group ORDER BY netSales DESC
    `).all(params),
    topProducts: db.prepare(`
      SELECT product_name AS name, SUM(qty) AS quantity, SUM(net_amount) AS netSales,
        COUNT(DISTINCT invoice_key) AS invoices
      FROM sales_lines ${sql} GROUP BY product_code ORDER BY netSales DESC LIMIT 25
    `).all(params),
    productPairs: (productPairs as any[]).map((row) => ({
      ...row,
      supportPct: invoiceRows.length ? row.invoices / invoiceRows.length * 100 : 0,
    })),
    groupPairs,
  });
});
