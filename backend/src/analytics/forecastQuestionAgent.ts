import type Database from "better-sqlite3";
import type { AnalyticsWidget, ChartWidget, TableWidget } from "./presentation";
import type { SemanticCalculationResult } from "./semanticMeasureAgent";
import { classifySalesPerson, displayPersonName } from "./tshopManagement";
import { clamp, linearRegression, nextYearMonth } from "../lib/stats";
import { currentValueToFutureNominal } from "../lib/forecastMath";
import type { ExternalContext } from "../governance/governanceRepository";

interface ForecastOptions { externalContext?: readonly ExternalContext[] }

interface SalesMonthRow { employee: string; year: number; month: number; amount: number; qty: number }
interface GroupRow { employee: string; productGroup: string; year: number; month: number; amount: number }
interface VisitorForecast {
  employee: string; recentAverage: number; quantityTrendPct: number; forecast: number;
  focusGroup: string; focusReason: string;
}

function normalize(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim().toLowerCase();
}

export function isForecastAnalysisQuestion(message: string): boolean {
  const text = normalize(message);
  return /(پیش ?بینی|برآورد|ماه آینده|ماه بعد|آینده)/.test(text)
    && /(فروش|ویزیتور|بازاریاب|فروشنده|محصول|کالا|گروه)/.test(text);
}

function annualInflationAssumption(message: string, context: readonly ExternalContext[] = []): { value: number; source: "user" | "external" | "none"; sourceUrl?: string } {
  const explicit = normalize(message).match(/تورم(?:\s+(?:سالانه|ایران|فرضی))?\s*(?:را|رو|=|:)?\s*(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)/)?.[1];
  if (explicit) return { value: clamp(Number(explicit), 0, 300), source: "user" };
  const inflation = context.find((item) => /inflation|تورم/i.test(`${item.key} ${item.title}`));
  const normalizedSummary = inflation ? normalize(inflation.summary) : "";
  const match = normalizedSummary.match(/(\d+(?:[٫.]\d+)?)\s*(?:درصد|٪|%)/)?.[1]?.replace("٫", ".");
  if (match) return { value: clamp(Number(match), 0, 300), source: "external", sourceUrl: inflation?.sourceUrl };
  return { value: 0, source: "none" };
}

function periodKey(year: number, month: number): number { return year * 12 + month - 1; }

function weightedRecent(values: number[]): number {
  if (!values.length) return 0;
  const denominator = values.reduce((sum, _, index) => sum + index + 1, 0);
  return values.reduce((sum, value, index) => sum + value * (index + 1), 0) / denominator;
}

function trendRate(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return mean > 0 ? clamp(linearRegression(values).slope / mean, -0.35, 0.35) : 0;
}

function formatRial(value: number): string {
  return `${value.toLocaleString("fa-IR", { useGrouping: true, maximumFractionDigits: 0 })} ریال`;
}

function focusForVisitor(employee: string, rows: GroupRow[], recentPeriods: Set<number>, priorPeriods: Set<number>) {
  const byGroup = new Map<string, { recent: number; prior: number }>();
  for (const row of rows) {
    if (row.employee !== employee) continue;
    const current = byGroup.get(row.productGroup) ?? { recent: 0, prior: 0 };
    const key = periodKey(row.year, row.month);
    if (recentPeriods.has(key)) current.recent += row.amount;
    if (priorPeriods.has(key)) current.prior += row.amount;
    byGroup.set(row.productGroup, current);
  }
  const candidates = [...byGroup.entries()].map(([group, value]) => ({
    group, ...value, growthPct: value.prior > 0 ? ((value.recent - value.prior) / value.prior) * 100 : null,
  })).filter((row) => row.recent > 0).sort((a, b) => {
    const score = (row: typeof a) => row.recent * (1 + clamp((row.growthPct ?? 0) / 100, -0.5, 0.5));
    return score(b) - score(a);
  });
  const best = candidates[0];
  if (!best) return { group: "داده ناکافی", reason: "برای انتخاب گروه کالا، سابقه فروش کافی ثبت نشده است" };
  if (best.growthPct === null) return { group: best.group, reason: "بیشترین فروش ریالی دوره اخیر را داشته و دوره پایه قابل مقایسه موجود نیست" };
  return {
    group: best.group,
    reason: `در دوره اخیر فروش بالاتری داشته و نسبت به سه ماه قبل ${Math.abs(best.growthPct).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ ${best.growthPct >= 0 ? "رشد" : "افت"} کرده است`,
  };
}

export function tryBuildForecastAnalysis(message: string, db: Database.Database, options: ForecastOptions = {}): SemanticCalculationResult | null {
  if (!isForecastAnalysisQuestion(message)) return null;
  const inflation = annualInflationAssumption(message, options.externalContext);
  const annualInflation = inflation.value;
  const monthlyInflation = annualInflation / 100 / 12;
  const employees = (db.prepare("SELECT DISTINCT employee FROM sales_lines WHERE TRIM(COALESCE(employee,'')) <> ''").all() as Array<{ employee: string }>)
    .map((row) => row.employee).filter((employee) => classifySalesPerson(employee) === "visitor");
  if (!employees.length) return null;
  const employeeSet = new Set(employees);
  const salesRows = (db.prepare(`SELECT employee, year_jalali AS year, month_num AS month,
    SUM(net_amount) AS amount, SUM(qty) AS qty FROM sales_lines
    WHERE TRIM(COALESCE(employee,'')) <> '' GROUP BY employee, year_jalali, month_num`).all() as SalesMonthRow[])
    .filter((row) => employeeSet.has(row.employee));
  if (!salesRows.length) return null;
  const periods = [...new Set(salesRows.map((row) => periodKey(row.year, row.month)))].sort((a, b) => a - b).slice(-6);
  const recentKeys = periods.slice(-3);
  const recentPeriods = new Set(recentKeys);
  const priorPeriods = new Set(periods.slice(-6, -3));
  const groupRows = (db.prepare(`SELECT employee, COALESCE(NULLIF(TRIM(product_group),''),'بدون گروه') AS productGroup,
    year_jalali AS year, month_num AS month, SUM(net_amount) AS amount FROM sales_lines
    WHERE TRIM(COALESCE(employee,'')) <> '' GROUP BY employee, product_group, year_jalali, month_num`).all() as GroupRow[])
    .filter((row) => employeeSet.has(row.employee));

  const rows: VisitorForecast[] = employees.flatMap((employee) => {
    const own = salesRows.filter((row) => row.employee === employee);
    const values = recentKeys.map((key) => own.find((row) => periodKey(row.year, row.month) === key) ?? { amount: 0, qty: 0 });
    const amounts = values.map((row) => Number(row.amount) || 0);
    const quantities = values.map((row) => Number(row.qty) || 0);
    const totalQty = quantities.reduce((sum, value) => sum + value, 0);
    const averageUnitPrice = totalQty > 0 ? amounts.reduce((sum, value) => sum + value, 0) / totalQty : 0;
    const qtyTrend = trendRate(quantities);
    const projectedQty = Math.max(0, weightedRecent(quantities) * (1 + qtyTrend));
    const forecast = averageUnitPrice > 0
      ? projectedQty * currentValueToFutureNominal(averageUnitPrice, monthlyInflation, 1)
      : Math.max(0, weightedRecent(amounts) * (1 + trendRate(amounts)) * (1 + monthlyInflation));
    if (forecast <= 0 && amounts.every((value) => value <= 0)) return [];
    const focus = focusForVisitor(employee, groupRows, recentPeriods, priorPeriods);
    return [{ employee: displayPersonName(employee), recentAverage: weightedRecent(amounts), quantityTrendPct: qtyTrend * 100,
      forecast: Math.round(forecast), focusGroup: focus.group, focusReason: focus.reason }];
  }).sort((a, b) => b.forecast - a.forecast);
  if (!rows.length) return null;

  const latest = salesRows.reduce((a, b) => periodKey(b.year, b.month) > periodKey(a.year, a.month) ? b : a, salesRows[0]);
  const next = nextYearMonth(latest.year, latest.month);
  const nextLabel = `${next.year}/${String(next.month).padStart(2, "0")}`;
  const totalForecast = rows.reduce((sum, row) => sum + row.forecast, 0);
  const details = rows.map((row) => `- **${row.employee}:** حدود **${formatRial(row.forecast)}**؛ تمرکز پیشنهادی: **${row.focusGroup}**، چون ${row.focusReason}.`).join("\n");
  const reply = [
    inflation.source === "none"
      ? `برآورد فروش ویزیتورها برای **${nextLabel}** بدون تعدیل تورم انجام شد؛ نرخ تازه و قابل استناد در زمینه سیستم ثبت نشده است.`
      : `برآورد فروش ویزیتورها برای **${nextLabel}** با فرض تورم سالانه **${annualInflation.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪** از ${inflation.source === "user" ? "فرض صریح کاربر" : "زمینه بیرونی تازه"} انجام شد (معادل ${(monthlyInflation * 100).toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪ ماهانه).`,
    details,
    `جمع برآورد: **${formatRial(totalForecast)}**. این پیش‌بینی سناریویی است: مقدار فروش از روند تعدادی سه ماه اخیر و قیمت متوسط هر واحد ساخته شده و ${inflation.source === "none" ? "به‌علت نبود نرخ تازه، تعدیل تورمی اعمال نشده است" : "تورم فقط روی قیمت ماه آینده اعمال شده است"}.`,
  ].join("\n\n");
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "forecast.visitor_sales", title: `جمع پیش‌بینی فروش ویزیتورها — ${nextLabel}`, value: totalForecast, unit: "rial" },
    { type: "chart", chartType: "bar", title: `پیش‌بینی فروش هر ویزیتور — ${nextLabel}`, labels: rows.map((row) => row.employee),
      series: [{ metricId: "forecast.visitor_sales", name: "فروش پیش‌بینی‌شده", values: rows.map((row) => row.forecast), unit: "rial" }] } satisfies ChartWidget,
    { type: "table", title: "برآورد و پیشنهاد تمرکز کالا", columns: [
      { key: "employee", label: "ویزیتور", unit: "text" }, { key: "recentAverage", label: "میانگین وزنی اخیر", unit: "rial" },
      { key: "quantityTrendPct", label: "روند تعدادی", unit: "percent" }, { key: "forecast", label: "پیش‌بینی ماه آینده", unit: "rial" },
      { key: "focusGroup", label: "گروه تمرکز", unit: "text" }, { key: "focusReason", label: "دلیل", unit: "text" },
    ], rows: rows.map((row) => ({ ...row }) as Record<string, string | number | null>) } satisfies TableWidget,
  ];
  const generatedAt = new Date().toISOString();
  return { reply, measures: ["forecast.visitor_sales", "sales.quantity", "sales.net_amount"], dimension: "employee",
    presentation: { id: `forecast-visitors-${Date.now()}`, topic: "sales", title: "پیش‌بینی فروش ویزیتورها و تمرکز کالا",
      summary: `فروش اسمی ویزیتورها برای ${nextLabel} حدود ${formatRial(totalForecast)} برآورد شده است.`, generatedAt,
      sourceLabel: "موتور پیش‌بینی قطعی TeaShop", widgets, explainability: { method: "deterministic-metrics", evidence: [{
        metricId: "forecast.visitor_sales", label: "پیش‌بینی فروش اسمی ماه آینده هر ویزیتور",
        definition: "پیش‌بینی تعدادی بر پایه میانگین وزنی و شیب سه ماه اخیر، ضربدر قیمت متوسط هر واحد با تعدیل تورم یک‌ماهه.",
        formula: "forecast_qty = weighted_avg(last_3_qty) × (1 + clamped_qty_trend); forecast_sales = forecast_qty × avg_unit_price × (1 + annual_inflation/12)",
        source: "management.db / sales_lines", asOf: generatedAt,
      }], caveats: [
        "این خروجی برآورد سناریویی است و تعهد یا پیش‌بینی قطعی فروش نیست.",
        inflation.source === "external" ? `نرخ تورم از زمینه بیرونی تاریخ‌دار استفاده شده است: ${inflation.sourceUrl ?? "منبع ثبت‌شده"}.` : inflation.source === "user" ? "نرخ تورم، فرض صریح همین درخواست کاربر است." : "هیچ نرخ تورم جاری ساخته نشده است؛ برای تعدیل، زمینه بیرونی تازه یا نرخ صریح کاربر لازم است.",
        "پیشنهاد گروه کالا از فروش و شتاب سه ماه اخیر همان ویزیتور ساخته می‌شود و موجودی، کمپین و تغییر قیمت آتی را در بر نمی‌گیرد.",
      ] } } };
}
