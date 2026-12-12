import type Database from "better-sqlite3";
import { jalaaliMonthLength } from "jalaali-js";
import { acquisitionRate, loadHorecaAcquisition, periodAt, periodIndex, type SalesPeriod } from "./horecaAcquisition";

export const SALES_SCORE_TYPES = ["visitor", "cashier", "ecommerce", "branch"] as const;
export type SalesScoreType = typeof SALES_SCORE_TYPES[number];
export const SCORE_LABELS: Record<SalesScoreType, string> = {
  visitor: "ویزیتور هورکا", cashier: "صندوق‌دار", ecommerce: "ایکامرس", branch: "شعبه",
};
export const SCORE_MAX = 120;
export const SCORE_SOURCE = "گزارش کل فروش یکپارچه.xlsx / گزارش فروش و شیت‌های تارگت";
const STORES = new Set([
  "فروشگاه آرمیتاژ", "فروشگاه سجاد", "فروشگاه سیتی استار", "فروشگاه مهر کوهسنگی",
  "فروشگاه هتل میزبان بابلسر", "فروشگاه هدیش مال",
]);

interface SalesGroup {
  period: number; center: string; employee: string; group: string; product: string; qty: number; amount: number;
}
interface Target {
  type: SalesScoreType; entity: string; group: string; center: string | null; target: number; stretch: number;
}
export interface ScorecardFilters {
  type?: SalesScoreType;
  period?: SalesPeriod;
  groups?: string[];
}
interface Totals { qty: number; amount: number; smallGrams: number; largeGrams: number }
interface GroupScore {
  group: string; target: number; stretch: number;
  actualQty: number | null; actualAmount: number | null;
  referencePerUnit: number | null; referenceAmount: number | null;
  quantityScore: number | null; amountScore: number | null; score: number | null;
}
const cap = (points: number) => Math.min(SCORE_MAX, Math.max(0, points));
export function salesQuantityScore(actual: number, target: number, stretch: number) {
  if (target <= 0) return null;
  if (actual <= target) return cap(actual / target * 100);
  return stretch > target ? cap(100 + (actual - target) / (stretch - target) * 20) : 100;
}
const ratioPoints = (actual: number, reference: number) => reference > 0 ? cap(actual / reference * 100) : null;
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const add = (sum: Totals, r: SalesGroup) => {
  sum.qty += r.qty ?? 0;
  sum.amount += r.amount ?? 0;
  if (r.group === "دمنوش") {
    // The BI weight column takes digits from the three characters before «گرمی».
    const name = (r.product ?? "").replaceAll(" ", "");
    const end = name.indexOf("گرمی");
    const grams = end > 0 ? Number(name.slice(Math.max(0, end - 3), end).replace(/[^0-9]/g, "")) : 0;
    if (grams >= 350) sum.largeGrams += grams * r.qty;
    else sum.smallGrams += grams * r.qty;
  }
  return sum;
};
const empty = (): Totals => ({ qty: 0, amount: 0, smallGrams: 0, largeGrams: 0 });
function units(sum: Totals, type: SalesScoreType, group: string) {
  return type === "visitor" && group === "دمنوش"
    ? Math.floor(sum.smallGrams / 600) + Math.floor(sum.largeGrams / 600)
    : sum.qty;
}

function getTargets(db: Database.Database, type: SalesScoreType, selected: SalesPeriod): Target[] {
  const hasBranch = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cashier_target_branches'").get();
  const branch = type === "cashier" && hasBranch;
  return db.prepare(`
    SELECT t.target_type AS type, t.entity, t.product_group AS "group",
           ${branch ? "b.center" : "NULL"} AS center, t.target_qty AS target, COALESCE(t.over_target_qty,0) AS stretch
    FROM main.targets t ${branch ? "LEFT JOIN main.cashier_target_branches b ON b.target_rowid=t.rowid" : ""}
    WHERE t.target_type=? AND t.year_jalali=? AND t.month_num=? AND t.target_qty>0 AND t.entity<>'' AND t.product_group<>''
  `).all(type, selected.year, selected.month) as Target[];
}
function referenceCenter(type: SalesScoreType, center: string) {
  if (type === "visitor") return center === "هورکا";
  if (type === "ecommerce") return center === "e-commerce";
  return STORES.has(center);
}
function groupScore(target: Target, selected: number, rows: SalesGroup[], assignmentKnown: boolean): GroupScore {
  const isRelevant = (r: SalesGroup) => r.group === target.group && referenceCenter(target.type, r.center);
  const historical = new Map<number, Totals>();
  const actual = empty();
  for (const r of rows) {
    if (!isRelevant(r)) continue;
    if (r.period === selected) {
      const matches = target.type === "branch" ? r.center === target.entity
        : r.employee === target.entity && (target.type !== "cashier" || r.center === target.center);
      if (matches) add(actual, r);
    } else {
      const totals = historical.get(r.period) ?? empty();
      historical.set(r.period, add(totals, r));
    }
  }
  let referenceQty = 0, referenceSales = 0;
  for (const totals of historical.values()) {
    referenceQty += units(totals, target.type, target.group);
    referenceSales += totals.amount;
  }
  const referencePerUnit = referenceQty > 0 && referenceSales > 0 ? referenceSales / referenceQty : null;
  const referenceAmount = referencePerUnit === null ? null : target.target * referencePerUnit;
  const actualQty = assignmentKnown ? units(actual, target.type, target.group) : null;
  const actualAmount = assignmentKnown ? actual.amount : null;
  const quantityScore = actualQty === null ? null : salesQuantityScore(actualQty, target.target, target.stretch);
  const amountScore = referenceAmount === null || actualAmount === null ? null : ratioPoints(actualAmount, referenceAmount);
  const amountWeight = target.group === "اکسسوری" ? 0.75 : 0.5;
  return {
    group: target.group, target: target.target, stretch: target.stretch, actualQty, actualAmount,
    referencePerUnit, referenceAmount, quantityScore, amountScore,
    score: amountScore === null || quantityScore === null || target.type === "visitor"
      ? null : (1 - amountWeight) * quantityScore + amountWeight * amountScore,
  };
}

export function getSalesScorecards(db: Database.Database, filters: ScorecardFilters = {}) {
  const type = filters.type ?? "visitor";
  const periods = db.prepare(`SELECT DISTINCT year_jalali AS year, month_num AS month FROM main.targets
    WHERE target_type=? AND target_qty>0 AND year_jalali BETWEEN 1300 AND 1500 AND month_num BETWEEN 1 AND 12
    ORDER BY year DESC,month DESC`).all(type) as SalesPeriod[];
  const period = filters.period ?? periods[0] ?? null;
  if (!period) return { source: SCORE_SOURCE, type, period, periods, latestDay: null, partial: false, sourceQuantity: false, groups: [], rows: [] };
  const selected = periodIndex(period.year, period.month);
  const candidates = getTargets(db, type, period);
  const groups = [...new Set(candidates.map(row => row.group))].sort();
  const sourceQuantity = Boolean(db.prepare("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='sales_source_quantities'").get());
  const sales = db.prepare(`
    SELECT year_jalali*12+month_num-1 AS period, center, employee, product_group AS "group",
           CASE WHEN center='هورکا' AND product_group='دمنوش' THEN product_name ELSE '' END AS product,
           SUM(${sourceQuantity ? "CASE WHEN q.normalized_qty=s.qty THEN q.source_qty ELSE s.qty END" : "s.qty"}) AS qty,
           SUM(s.net_amount) AS amount
    FROM main.sales_lines s
    ${sourceQuantity ? "LEFT JOIN main.sales_source_quantities q ON q.sale_rowid=s.rowid" : ""}
    WHERE year_jalali*12+month_num-1 BETWEEN ? AND ?
    GROUP BY period, center, employee, product_group, product
  `).all(selected - 3, selected) as SalesGroup[];
  const dateRows = db.prepare("SELECT DISTINCT invoice_date_jalali AS date, center FROM main.sales_lines WHERE year_jalali=? AND month_num=?")
    .all(period.year, period.month) as { date: string; center: string }[];
  const latestDay = Math.max(0, ...dateRows.filter(row => referenceCenter(type, row.center)).map(row => Number(row.date?.split(/[/-]/).at(-1)) || 0)) || null;
  const targets = new Map<string, Target>();
  const availableGroups = new Set(filters.groups ?? []);
  for (const raw of candidates) {
    if (availableGroups.size && !availableGroups.has(raw.group)) continue;
    const observedCenters = type === "cashier" && !raw.center ? new Set(sales
      .filter(r => r.period === selected && r.employee === raw.entity && STORES.has(r.center)).map(r => r.center)) : null;
    const target = { ...raw, center: raw.center ?? (observedCenters?.size === 1 ? [...observedCenters][0] : null) };
    const key = JSON.stringify([target.entity, target.center, target.group]);
    const previous = targets.get(key);
    if (previous) { previous.target += target.target; previous.stretch += target.stretch; }
    else targets.set(key, target);
  }

  const acquisition = type === "visitor" ? loadHorecaAcquisition(db) : null;
  const baseline = acquisition ? acquisitionRate([1, 2, 3].reduce((sum, offset) => {
    const counts = acquisition.count(selected - offset);
    return { buyers: sum.buyers + counts.buyers, newCustomers: sum.newCustomers + counts.newCustomers };
  }, { buyers: 0, newCustomers: 0 })) : null;
  const byEntity = new Map<string, { entity: string; center: string | null; details: GroupScore[] }>();
  for (const target of targets.values()) {
    const key = JSON.stringify([target.entity, target.center]);
    const card = byEntity.get(key) ?? { entity: target.entity, center: target.center, details: [] };
    card.details.push(groupScore(target, selected, sales, Boolean(latestDay) && (type !== "cashier" || Boolean(target.center))));
    byEntity.set(key, card);
  }
  const sum = (rows: GroupScore[], field: "actualQty" | "actualAmount" | "referenceAmount" | "target" | "stretch") =>
    rows.reduce((value, row) => value + (row[field] ?? 0), 0);
  const rows = [...byEntity.values()].map(card => {
    const usable = card.details.filter(row => row.referenceAmount !== null && row.amountScore !== null);
    const known = card.details.every(row => row.actualQty !== null);
    const counts = acquisition?.count(selected, [card.entity]) ?? null;
    const rate = counts ? acquisitionRate(counts) : null;
    const acquisitionScore = rate !== null && baseline !== null ? ratioPoints(rate, baseline) : null;
    const target = sum(card.details, "target"), stretch = sum(card.details, "stretch");
    const actualQty = known ? sum(card.details, "actualQty") : null;
    const actualAmount = known ? sum(card.details, "actualAmount") : null;
    const referenceAmount = sum(usable, "referenceAmount");
    const comparableAmount = sum(usable, "actualAmount");
    const qtyScore = type === "visitor" && actualQty !== null ? salesQuantityScore(actualQty, target, stretch) : null;
    const valueScore = type === "visitor" && actualAmount !== null ? ratioPoints(comparableAmount, referenceAmount) : null;
    const provisional = type === "visitor" ? qtyScore !== null && valueScore !== null && acquisitionScore !== null
      ? 0.4 * qtyScore + 0.35 * valueScore + 0.25 * acquisitionScore : null
      : mean(usable.flatMap(row => row.score === null ? [] : [row.score]));
    return {
      ...card, target, stretch, actualQty, actualAmount,
      referenceAmount: referenceAmount || null,
      quantityScore: qtyScore,
      amountScore: valueScore,
      attainmentPct: actualQty !== null ? actualQty / target * 100 : null,
      revenuePct: referenceAmount > 0 ? comparableAmount / referenceAmount * 100 : null,
      acquisition: counts ? { ...counts, ratePct: rate, baselinePct: baseline, score: acquisitionScore } : null,
      referenceGroups: card.details.filter(row => row.referenceAmount !== null).length,
      totalGroups: card.details.length,
      completeScore: usable.length === card.details.length ? provisional : null,
      provisionalScore: provisional,
      details: card.details.sort((a, b) => a.group.localeCompare(b.group, "fa-IR")),
    };
  });
  rows.sort((a, b) => (b.completeScore ?? -1) - (a.completeScore ?? -1)
    || (b.provisionalScore ?? -1) - (a.provisionalScore ?? -1) || a.entity.localeCompare(b.entity, "fa-IR"));
  const partial = latestDay !== null && latestDay < jalaaliMonthLength(period.year, period.month);
  return { source: SCORE_SOURCE, type, period, periods, latestDay, partial, sourceQuantity, groups, rows };
}
export const baselinePeriods = (period: SalesPeriod) => [3, 2, 1].map(offset => periodAt(periodIndex(period.year, period.month) - offset));
