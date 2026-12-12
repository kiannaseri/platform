import { Router } from "express";
import { managementDb } from "../../db";
import { targetAttainmentStatus } from "../../analytics/tshopInsights";
import { parseDashboardFilters, targetWhere } from "./query";

export const tshopTargetsRouter = Router();

interface TargetRow {
  targetType: "visitor" | "branch" | "cashier" | "ecommerce";
  entity: string;
  productGroup: string;
  year: number;
  month: number;
  targetQty: number;
  overTargetQty: number;
}

function actualKey(entity: string, group: string, year: number, month: number) {
  return `${entity}||${group}||${year}||${month}`;
}

tshopTargetsRouter.get("/", (req, res) => {
  const db = managementDb();
  const filters = parseDashboardFilters(req.query as Record<string, unknown>);
  const { sql, params } = targetWhere(filters);
  const targets = db.prepare(`
    SELECT target_type AS targetType, entity, product_group AS productGroup,
      year_jalali AS year, month_num AS month, target_qty AS targetQty, over_target_qty AS overTargetQty
    FROM targets ${sql}
    ORDER BY year_jalali, month_num, target_type, entity, product_group
  `).all(params) as TargetRow[];

  const salesActual = (dimension: "center" | "employee") => db.prepare(`
    SELECT ${dimension} AS entity, product_group AS productGroup, year_jalali AS year, month_num AS month,
      SUM(qty) AS actualQty
    FROM sales_lines GROUP BY ${dimension}, product_group, year_jalali, month_num
  `).all() as { entity: string; productGroup: string; year: number; month: number; actualQty: number }[];
  const ecommerceActual = db.prepare(`
    SELECT employee AS entity, product_group AS productGroup, year_jalali AS year, month_num AS month,
      SUM(qty) AS actualQty
    FROM sales_lines WHERE center = 'e-commerce'
    GROUP BY employee, product_group, year_jalali, month_num
  `).all() as { entity: string; productGroup: string; year: number; month: number; actualQty: number }[];
  const maps = {
    branch: new Map(salesActual("center").map((row) => [actualKey(row.entity, row.productGroup, row.year, row.month), row.actualQty])),
    visitor: new Map(salesActual("employee").map((row) => [actualKey(row.entity, row.productGroup, row.year, row.month), row.actualQty])),
    ecommerce: new Map(ecommerceActual.map((row) => [actualKey(row.entity, row.productGroup, row.year, row.month), row.actualQty])),
    cashier: new Map(salesActual("employee").map((row) => [actualKey(row.entity, row.productGroup, row.year, row.month), row.actualQty])),
  };

  const rows = targets.map((target) => {
    const actualQty = maps[target.targetType].get(actualKey(target.entity, target.productGroup, target.year, target.month)) ?? 0;
    const attainmentPct = target.targetQty > 0 ? actualQty / target.targetQty * 100 : 0;
    return {
      ...target,
      actualQty,
      attainmentPct,
      gapQty: actualQty - target.targetQty,
      status: targetAttainmentStatus(actualQty, target.targetQty, target.overTargetQty),
    };
  });
  const actualQty = rows.reduce((sum, row) => sum + row.actualQty, 0);
  const targetQty = rows.reduce((sum, row) => sum + row.targetQty, 0);
  const overTargetQty = rows.reduce((sum, row) => sum + row.overTargetQty, 0);

  function aggregate(key: "targetType" | "entity" | "productGroup") {
    const map = new Map<string, { name: string; actualQty: number; targetQty: number; overTargetQty: number }>();
    for (const row of rows) {
      const name = row[key];
      const current = map.get(name) ?? { name, actualQty: 0, targetQty: 0, overTargetQty: 0 };
      current.actualQty += row.actualQty;
      current.targetQty += row.targetQty;
      current.overTargetQty += row.overTargetQty;
      map.set(name, current);
    }
    return [...map.values()].map((row) => ({
      ...row,
      attainmentPct: row.targetQty > 0 ? row.actualQty / row.targetQty * 100 : 0,
      status: targetAttainmentStatus(row.actualQty, row.targetQty, row.overTargetQty),
    })).sort((a, b) => b.attainmentPct - a.attainmentPct);
  }

  const periods = new Map<string, { year: number; month: number; actualQty: number; targetQty: number }>();
  for (const row of rows) {
    const key = `${row.year}/${row.month}`;
    const current = periods.get(key) ?? { year: row.year, month: row.month, actualQty: 0, targetQty: 0 };
    current.actualQty += row.actualQty;
    current.targetQty += row.targetQty;
    periods.set(key, current);
  }

  const options = <T extends { value: unknown }>(query: string) =>
    (db.prepare(query).all() as T[]).map((row) => row.value).filter(Boolean);
  res.json({
    source: "گزارش کل فروش یکپارچه.xlsx / شیت‌های تارگت و گزارش فروش",
    filters: {
      years: options<{ value: number }>("SELECT DISTINCT year_jalali AS value FROM targets ORDER BY value DESC"),
      months: options<{ value: number }>("SELECT DISTINCT month_num AS value FROM targets ORDER BY value"),
      types: options<{ value: string }>("SELECT DISTINCT target_type AS value FROM targets ORDER BY value"),
      entities: options<{ value: string }>("SELECT DISTINCT entity AS value FROM targets ORDER BY value"),
      groups: options<{ value: string }>("SELECT DISTINCT product_group AS value FROM targets ORDER BY value"),
    },
    kpis: {
      actualQty,
      targetQty,
      overTargetQty,
      attainmentPct: targetQty > 0 ? actualQty / targetQty * 100 : 0,
      achievedRows: rows.filter((row) => row.status !== "عقب‌مانده").length,
      overTargetRows: rows.filter((row) => row.status === "بیش‌ازهدف").length,
      remainingQty: Math.max(0, targetQty - actualQty),
    },
    byType: aggregate("targetType"),
    byEntity: aggregate("entity"),
    byGroup: aggregate("productGroup"),
    monthly: [...periods.values()].sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).map((row) => ({
      ...row,
      attainmentPct: row.targetQty > 0 ? row.actualQty / row.targetQty * 100 : 0,
    })),
    rows,
  });
});
