import { Router } from "express";
import { managementDataAvailable, managementDb } from "../db";
import { previousYearMonth } from "../lib/jalali";
import { average, clamp, linearRegression, momGrowthRates, nextYearMonth, stddev } from "../lib/stats";
import { currentValueToFutureNominal } from "../lib/forecastMath";
import { canReadPnl } from "../security/analyticsAccess";
import type { AuthedRequest } from "../middleware/requireAuth";
import { forecastArchive } from "../services/forecastArchive";
import { quantityBacktest, completedForecastMonth, type ForecastActual } from "../analytics/forecastEvaluation";
import { readDataVersion } from "../ai/analysisBootstrap";
import type Database from "better-sqlite3";
import type { AppRole } from "../security/authorization";

export const forecastRouter = Router();

const DEFAULT_ANNUAL_INFLATION_PCT = 60;
const DEFAULT_ANNUAL_FX_DEPRECIATION_PCT = 56;

interface ForecastQuery {
  recencyWeight: number;
  categoryWeight: number;
  concentrationWeight: number;
  inflationPct: number;
  horizonMonths: number;
}

function parseQuery(q: Record<string, unknown>): ForecastQuery {
  const num = (value: unknown, fallback: number, min: number, max: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
  };
  return {
    recencyWeight: num(q.recencyWeight, 50, 0, 100),
    categoryWeight: num(q.categoryWeight, 50, 0, 100),
    concentrationWeight: num(q.concentrationWeight, 50, 0, 100),
    inflationPct: num(q.inflationPct, DEFAULT_ANNUAL_INFLATION_PCT, 0, 300),
    horizonMonths: Math.round(num(q.horizonMonths, 3, 1, 6)),
  };
}

interface MonthRow { year: number; month: number; ym: string }

function ymRange(from: { year: number; month: number }, count: number): MonthRow[] {
  const rows: MonthRow[] = [];
  let current = from;
  for (let index = 0; index < count; index += 1) {
    rows.push({ ...current, ym: `${current.year}/${String(current.month).padStart(2, "0")}` });
    current = nextYearMonth(current.year, current.month);
  }
  return rows;
}

function fillSeries(rows: { ym: string; value: number }[], months: MonthRow[]): number[] {
  const values = new Map(rows.map((row) => [row.ym, Number(row.value) || 0]));
  return months.map((month) => values.get(month.ym) ?? 0);
}

export function calculateForecastOverview(db: Database.Database, query: Record<string, unknown>, role: AppRole) {
  const q = parseQuery(query);
  const monthlyInflation = (1 + q.inflationPct / 100) ** (1 / 12) - 1;
  const maxDate = (db.prepare("SELECT MAX(invoice_date_jalali) AS value FROM sales_lines").get() as { value: string | null }).value;
  if (!maxDate) {
    throw new Error("داده فروش موجود نیست");
  }

  const lastComplete = completedForecastMonth(maxDate);
  let cursor = lastComplete;
  for (let index = 0; index < 17; index += 1) cursor = previousYearMonth(cursor.year, cursor.month);
  const historyMonths = ymRange(cursor, 18);
  const salesRows = db.prepare(
    `SELECT printf('%04d/%02d', year_jalali, month_num) AS ym, SUM(net_amount) AS value
     FROM sales_lines GROUP BY year_jalali, month_num`
  ).all() as { ym: string; value: number }[];
  const lastYm = `${lastComplete.year}/${String(lastComplete.month).padStart(2, "0")}`;
  if (salesRows.filter((row) => row.ym <= lastYm).length < 3) throw new Error("برای پیش‌بینی قابل ارزیابی، حداقل سه ماه کامل فروش لازم است.");
  if (!salesRows.some((row) => row.ym === lastYm)) throw new Error("داده آخرین ماه کامل در منبع فروش موجود نیست؛ پیش‌بینی صفر به‌جای داده غایب ساخته نمی‌شود.");
  const nominalHistory = fillSeries(salesRows, historyMonths);
  const realHistory = nominalHistory.map((value, index) => value * (1 + monthlyInflation) ** (nominalHistory.length - 1 - index));
  const growthRates = momGrowthRates(realHistory);
  const recentGrowth = average(growthRates.slice(-3));
  const longTermGrowth = average(growthRates);
  const blendedGrowth = recentGrowth * (q.recencyWeight / 100) + longTermGrowth * (1 - q.recencyWeight / 100);
  const volatility = stddev(growthRates);

  const byCenterRaw = db.prepare(
    `SELECT center, printf('%04d/%02d', year_jalali, month_num) AS ym, SUM(net_amount) AS value
     FROM sales_lines WHERE center IS NOT NULL AND TRIM(center) <> ''
     GROUP BY center, year_jalali, month_num`
  ).all() as { center: string; ym: string; value: number }[];
  let bottomUpNextReal = 0;
  const byCenter = Array.from(new Set(byCenterRaw.map((row) => row.center))).map((center) => {
    const nominal = fillSeries(byCenterRaw.filter((row) => row.center === center), historyMonths);
    const real = nominal.map((value, index) => value * (1 + monthlyInflation) ** (nominal.length - 1 - index));
    const centerGrowth = average(momGrowthRates(real).slice(-3));
    bottomUpNextReal += (real.at(-1) ?? 0) * (1 + centerGrowth);
    const recent = real.slice(-3).reduce((sum, value) => sum + value, 0);
    const prior = real.slice(-6, -3).reduce((sum, value) => sum + value, 0);
    return {
      center,
      recentGrowthPct: prior > 0 ? ((recent - prior) / prior) * 100 : null,
      lastMonthNominal: nominal.at(-1) ?? 0,
    };
  }).sort((a, b) => (b.recentGrowthPct ?? -Infinity) - (a.recentGrowthPct ?? -Infinity));

  const topDownNextReal = (realHistory.at(-1) ?? 0) * (1 + blendedGrowth);
  const blendedNextReal = topDownNextReal * (1 - q.categoryWeight / 100) + bottomUpNextReal * (q.categoryWeight / 100);
  let runningReal = blendedNextReal;
  const forecast = ymRange(nextYearMonth(lastComplete.year, lastComplete.month), q.horizonMonths).map((month, index) => {
    if (index > 0) runningReal *= 1 + blendedGrowth;
    const monthsAhead = index + 1;
    const band = runningReal * volatility * Math.sqrt(monthsAhead);
    return {
      ...month,
      nominal: Math.round(currentValueToFutureNominal(runningReal, monthlyInflation, monthsAhead)),
      real: Math.round(runningReal),
      nominalLow: Math.round(Math.max(0, currentValueToFutureNominal(runningReal - band, monthlyInflation, monthsAhead))),
      nominalHigh: Math.round(currentValueToFutureNominal(runningReal + band, monthlyInflation, monthsAhead)),
    };
  });
  const actuals = db.prepare(`SELECT year_jalali AS year,month_num AS month,SUM(net_amount) AS amount,SUM(qty) AS qty FROM sales_lines GROUP BY year_jalali,month_num ORDER BY year_jalali,month_num`).all() as ForecastActual[];
  const completeActuals = actuals.filter((row) => row.year * 12 + row.month <= lastComplete.year * 12 + lastComplete.month);
  const quantityBase = average(completeActuals.slice(-3).map((row) => row.qty));
  const quantityForecast = forecast.map(() => quantityBase);
  forecastArchive().record({ dataVersion: readDataVersion(db) ?? "", origin: lastComplete, parameters: { ...q }, points: forecast, quantityForecast });
  const evaluation = forecastArchive().evaluate(actuals, lastComplete.year * 12 + lastComplete.month);

  const groupRows = db.prepare(
    `SELECT COALESCE(NULLIF(TRIM(product_group),''),'بدون گروه') AS product_group,
            printf('%04d/%02d', year_jalali, month_num) AS ym, SUM(net_amount) AS value
     FROM sales_lines GROUP BY product_group, year_jalali, month_num`
  ).all() as { product_group: string; ym: string; value: number }[];
  const recentYms = new Set(historyMonths.slice(-3).map((row) => row.ym));
  const priorYms = new Set(historyMonths.slice(-6, -3).map((row) => row.ym));
  const groups = Array.from(new Set(groupRows.map((row) => row.product_group)));
  const byProductGroup = groups.map((group) => {
    const rows = groupRows.filter((row) => row.product_group === group);
    const recentAmount = rows.filter((row) => recentYms.has(row.ym)).reduce((sum, row) => sum + row.value, 0);
    const priorAmount = rows.filter((row) => priorYms.has(row.ym)).reduce((sum, row) => sum + row.value, 0);
    return { group, recentAmount, growthPct: priorAmount > 0 ? ((recentAmount - priorAmount) / priorAmount) * 100 : null };
  }).filter((row) => row.group !== "بدون گروه" && row.recentAmount > 0)
    .sort((a, b) => (b.growthPct ?? -Infinity) - (a.growthPct ?? -Infinity));

  const customerTotals = db.prepare(
    `SELECT COALESCE(customer_code, customer_name) AS code, SUM(net_amount) AS total
     FROM sales_lines GROUP BY COALESCE(customer_code, customer_name) ORDER BY total DESC`
  ).all() as { code: string; total: number }[];
  const totalRevenue = customerTotals.reduce((sum, row) => sum + row.total, 0);
  const share = (count: number) => totalRevenue > 0
    ? customerTotals.slice(0, count).reduce((sum, row) => sum + row.total, 0) / totalRevenue * 100
    : 0;
  const top5Share = share(5);
  const top10Share = share(10);

  const receivablesHistory = db.prepare(
    `SELECT printf('%04d/%02d', year_jalali, month_num) AS ym,
            SUM(amount_unpaid) AS unpaid, SUM(invoice_net_amount) AS invoiced, SUM(amount_paid) AS paid
     FROM receivables GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num`
  ).all() as { ym: string; unpaid: number; invoiced: number; paid: number }[];
  const collectionRates = receivablesHistory.slice(-6)
    .filter((row) => row.invoiced > 0)
    .map((row) => row.paid / row.invoiced * 100);
  const collectionTrend = collectionRates.length >= 2 ? linearRegression(collectionRates).slope : 0;

  const pnlRows = db.prepare(
    `SELECT month_seq, period_date, item, amount_rial FROM pnl_summary
     WHERE item IN ('فروش خالص','سود/(زیان )ویژه','سود (زیان) نا ویژه') ORDER BY month_seq`
  ).all() as { month_seq: number; period_date: string; item: string; amount_rial: number }[];
  const pnlByMonth = new Map<number, { label: string; sales?: number; profit?: number }>();
  for (const row of pnlRows) {
    const entry = pnlByMonth.get(row.month_seq) ?? { label: row.period_date };
    if (row.item === "فروش خالص") entry.sales = row.amount_rial;
    else if (row.item === "سود/(زیان )ویژه") entry.profit = row.amount_rial;
    else if (entry.profit === undefined) entry.profit = row.amount_rial;
    pnlByMonth.set(row.month_seq, entry);
  }
  const marginHistory = Array.from(pnlByMonth, ([seq, row]) => ({
    seq,
    label: row.label,
    marginPct: row.sales && row.sales !== 0 ? (row.profit ?? 0) / row.sales * 100 : null,
  })).filter((row): row is { seq: number; label: string; marginPct: number } => row.marginPct !== null);
  const marginTrend = marginHistory.length >= 2 ? linearRegression(marginHistory.map((row) => row.marginPct)).slope : 0;

  const salesMomentum = clamp(50 + blendedGrowth * 300, 0, 100);
  const receivablesHealth = clamp(collectionRates.at(-1) ?? 50, 0, 100);
  const marginHealth = clamp(50 + marginTrend * 10, 0, 100);
  const concentrationHealth = clamp(100 - top10Share * (q.concentrationWeight / 100), 0, 100);

  const payload: any = {
    meta: {
      lastCompleteYm: `${lastComplete.year}/${String(lastComplete.month).padStart(2, "0")}`,
      appliedWeights: q,
      macroAssumptions: {
        annualInflationPctUsed: q.inflationPct,
        annualInflationPctDefault: DEFAULT_ANNUAL_INFLATION_PCT,
        annualFxDepreciationPctReference: DEFAULT_ANNUAL_FX_DEPRECIATION_PCT,
        asOf: "سناریوی قابل تنظیم مدیر",
        sources: ["داده‌های داخلی TeaShop", "نرخ تورم واردشده توسط کاربر"],
      },
    },
    sales: {
      history: historyMonths.map((month, index) => ({ ...month, nominal: Math.round(nominalHistory[index]) })),
      forecast,
      recentRealGrowthPctMonthly: recentGrowth * 100,
      longTermRealGrowthPctMonthly: longTermGrowth * 100,
      blendedRealGrowthPctMonthly: blendedGrowth * 100,
      quantityForecast,
      quantityGrowthPct: completeActuals.length >= 2 && completeActuals.at(-2)!.qty !== 0 ? (completeActuals.at(-1)!.qty / completeActuals.at(-2)!.qty - 1) * 100 : null,
      inflationMonthlyPct: monthlyInflation * 100,
    },
    evaluation: { ...evaluation, quantityBacktest: quantityBacktest(completeActuals) },
    byCenter,
    byProductGroup: byProductGroup.slice(0, 8),
    concentration: {
      top5SharePct: top5Share,
      top10SharePct: top10Share,
      topCustomers: customerTotals.slice(0, 10).map((row) => ({ code: row.code, sharePct: totalRevenue > 0 ? row.total / totalRevenue * 100 : 0 })),
    },
    receivables: { history: receivablesHistory.slice(-12), collectionRateTrendPctPerMonth: collectionTrend },
    margin: { history: marginHistory, trendPctPerMonth: marginTrend },
    healthScore: {
      salesMomentum,
      receivablesHealth,
      marginTrend: marginHealth,
      customerConcentration: concentrationHealth,
      overall: average([salesMomentum, receivablesHealth, marginHealth, concentrationHealth]),
    },
  };
  if (!canReadPnl(role)) {
    delete payload.margin;
    delete payload.healthScore.marginTrend;
  }
  return payload;
}

forecastRouter.get("/overview", (req: AuthedRequest, res) => {
  if (!managementDataAvailable()) return res.status(503).json({ error: "ابتدا داده مرجع را بارگذاری کنید." });
  try { res.json(calculateForecastOverview(managementDb(), req.query as Record<string, unknown>, req.user!.role)); }
  catch (error) { res.status(422).json({ error: error instanceof Error ? error.message : "پیش‌بینی با داده فعلی قابل محاسبه نیست." }); }
});
