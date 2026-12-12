import type Database from "better-sqlite3";
import type { PageCalculationContext } from "../ai/pageContext";
import { calculationTimeScope } from "./calculationScope";
import { getHorecaAcquisition, SALES_MONTHS, type SalesPeriod } from "./horecaAcquisition";
import type { AnalyticsWidget } from "./presentation";
import { getSalesScorecards, SALES_SCORE_TYPES, SCORE_LABELS, type SalesScoreType } from "./salesScorecards";
import type { SemanticCalculationResult } from "./semanticMeasureAgent";

interface ReportContext { path?: string; scope?: PageCalculationContext }
const digits = (text: string) => text.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
  .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const number = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
const fmt = (value: number | null) => value === null ? "—" : number.format(value);
const percent = (value: number | null) => value === null ? "—" : `${fmt(value)}٪`;
const dateLabel = (p: SalesPeriod) => `${SALES_MONTHS[p.month - 1]} ${fmt(p.year).replaceAll("٬", "")}`;

function reportKind(question: string, context?: ReportContext) {
  if (/باشگاه|وفادار|سود و زیان|حاشیه سود|پیش.?بینی|سالانه/.test(question)) return null;
  if (/امتیاز/.test(question) && /کارنامه|فروش|ویزیتور|صندوق|تارگت|شعب|ایکامرس|بازاریاب|هورکا/.test(question)) return "score";
  if (/مشتری(?:ان)? جدید|جذب مشتری|اولین خرید/.test(question) && (/هورکا/.test(question) || context?.path === "/customers-horeca")) return "acquisition";
  if (context?.scope && /همین (?:صفحه|گزارش)|این صفحه/.test(question) && context.path === "/sales-scorecards") return "score";
  return null;
}

function matchesName(question: string, name: string) {
  return question.replace(/\u200c/g, " ").includes(name.replace(/\u200c/g, " "));
}
function reportPeriod(question: string, db: Database.Database, context?: ReportContext) {
  const { params } = calculationTimeScope(question, db, "sales_lines");
  const months = Object.entries(params).filter(([key]) => key.startsWith("scopeMonth")).map(([, value]) => value);
  const scope = context?.scope;
  const fallbackYear = Number(scope?.fields.salesPeriod?.[0]) || (scope?.years.length === 1 ? scope.years[0] : undefined);
  const fallbackMonth = Number(scope?.fields.salesPeriod?.[1]) || (scope?.months.length === 1 ? scope.months[0] : undefined);
  const multi = months.length > 1 || (!months.length && !fallbackMonth && (scope?.months.length ?? 0) > 1)
    || (!params.year && !fallbackYear && (scope?.years.length ?? 0) > 1);
  const year = params.year ?? fallbackYear;
  const month = months[0] ?? fallbackMonth;
  const period = month && Number.isInteger(month) && month >= 1 && month <= 12
    ? { year: year ?? (db.prepare("SELECT MAX(year_jalali) AS y FROM main.sales_lines").get() as { y: number | null }).y ?? 1405, month } : undefined;
  return { multi, period, year };
}
function present(
  question: string,
  title: string,
  reply: string,
  id: string,
  formula: string,
  sourceLabel: string,
  widgets: AnalyticsWidget[],
  period?: SalesPeriod,
  caveats: string[] = [],
): SemanticCalculationResult {
  const generatedAt = new Date().toISOString();
  return {
    reply, measures: [id], dimension: null,
    presentation: {
      id: `domain-${id}-${Date.now()}`, title, topic: "sales", summary: reply, sourceLabel, widgets, generatedAt,
      appliedContext: { period: period ? dateLabel(period) : "دوره نامشخص", filters: [] },
      executionRecipe: { kind: "semantic", question },
      explainability: {
        method: "deterministic-metrics", caveats,
        evidence: [{ metricId: id, label: title, definition: title, formula, source: "management.db / sales_lines + targets", asOf: generatedAt }],
      },
    },
  };
}

export function tryBuildSalesPerformanceReport(question: string, db: Database.Database, context?: ReportContext): SemanticCalculationResult | null {
  const kind = reportKind(question, context);
  if (!kind) return null;
  const time = reportPeriod(question, db, context);
  const text = digits(question);
  if (kind === "acquisition") {
    const all = getHorecaAcquisition(db, { period: time.period });
    const named = all.employees.filter(name => matchesName(text, name));
    const range = text.match(/(?:از\s+)?(?:روز\s+)?(\d{1,2})\s+تا\s+(?:روز\s+)?(\d{1,2})(?!\d)/);
    const pageRange = context?.scope?.fields.acquisitionDays?.map(Number);
    const fromDay = range ? Number(range[1]) : pageRange?.[0] || undefined;
    const toDay = range ? Number(range[2]) : pageRange?.[1] || undefined;
    const period = time.period ?? (time.year && all.latest ? { year: time.year, month: time.year === all.latest.year ? all.latest.month : 12 } : undefined);
    const employees = named.length ? named : context?.scope?.fields.acquisitionEmployees ?? context?.scope?.fields.employees;
    const validRange = (fromDay ?? 1) >= 1 && (toDay ?? 31) <= 31 && (fromDay ?? 1) <= (toDay ?? 31);
    const report = time.multi || !validRange ? all : getHorecaAcquisition(db, { period, fromDay, toDay, employees });
    const r = report.totals;
    const title = "جذب مشتری هورکا";
    const reply = time.multi || !validRange ? "برای محاسبهٔ جذب، یک ماه و بازهٔ معتبر روزها را مشخص کنید."
      : !r || r.toDay < r.fromDay ? "در بازهٔ انتخابی دادهٔ خرید هورکا موجود نیست."
      : `در ${dateLabel(r)}، روزهای ${fmt(r.fromDay)} تا ${fmt(r.toDay)}${employees?.length ? ` برای ${employees.join("، ")}` : ""}، ${fmt(r.newCustomers)} مشتری جدید از ${fmt(r.buyers)} خریدار یکتا ثبت شد. نرخ جذب ${percent(r.ratePct)} و تغییر تعداد جذب نسبت به بازهٔ متناظر ماه قبل ${percent(r.growthPct)} بود.`;
    const widgets: AnalyticsWidget[] = r && !time.multi && validRange && r.toDay >= r.fromDay ? [
      { type: "kpi", metricId: "horeca.new_customers", title: "مشتری جدید هورکا", value: r.newCustomers, unit: "count" },
      { type: "kpi", metricId: "horeca.unique_buyers", title: "خریدار یکتای هورکا", value: r.buyers, unit: "count" },
      { type: "chart", chartType: "bar", title: "مشتری جدید هورکا به تفکیک ماه", labels: report.trend.map(dateLabel),
        series: [{ metricId: "horeca.new_customers", name: "مشتری جدید", values: report.trend.map(m => m.newCustomers), unit: "count" }] },
    ] : [];
    const response = present(question, title, reply, "horeca.new_customers", "یک شمارش به ازای هر کد با اولین خرید معتبر هورکا در دوره و انتساب به فروشندهٔ اولین خرید.", report.source, widgets, r ?? period);
    if (context?.scope || !widgets.length) delete response.presentation.executionRecipe;
    return response;
  }

  const typeFromQuestion = /صندوق/.test(text) ? "cashier" : /ایکامرس|ای کامرس|e-commerce/.test(text) ? "ecommerce"
    : /ویزیتور|بازاریاب|هورکا/.test(text) ? "visitor" : /شعب|فروشگاه/.test(text) ? "branch" : null;
  const knownNames = db.prepare("SELECT DISTINCT entity,target_type AS type FROM main.targets WHERE entity<>''").all() as { entity: string; type: string }[];
  const matches = knownNames.filter(row => matchesName(text, row.entity));
  const pageType = context?.scope?.fields.types?.[0];
  const fromName = matches.find(row => SALES_SCORE_TYPES.includes(row.type as SalesScoreType))?.type;
  const type = typeFromQuestion ?? (SALES_SCORE_TYPES.includes(pageType as SalesScoreType) ? pageType as SalesScoreType : undefined)
    ?? (fromName as SalesScoreType | undefined) ?? "visitor";
  const filters = { type, groups: context?.scope?.fields.groups };
  const base = getSalesScorecards(db, { ...filters, period: time.period });
  const yearPeriod = !time.period && time.year ? base.periods.find(p => p.year === time.year) : undefined;
  const result = yearPeriod ? getSalesScorecards(db, { ...filters, period: yearPeriod }) : base;
  const names = matches.filter(row => row.type === type).map(row => row.entity);
  const selectedNames = names.length ? names : context?.scope?.fields.entities ?? [];
  const noPeriod = time.multi || Boolean(!time.period && time.year && !yearPeriod);
  const filtered = noPeriod ? [] : result.rows.filter(row => !selectedNames.length || selectedNames.includes(row.entity));
  const top = text.match(/(?:^|\s)(\d{1,2}|یک|دو|سه|چهار|پنج)\s+(?:فروشنده|ویزیتور|صندوق|شعبه|بازاریاب)/)?.[1];
  const words = ["یک", "دو", "سه", "چهار", "پنج"];
  const limit = top ? Math.max(1, Math.min(30, Number(top) || words.indexOf(top) + 1)) : 12;
  const rows = filtered.slice(0, limit);
  const title = `کارنامه امتیاز فروش · ${SCORE_LABELS[type]}`;
  const reply = time.multi ? "کارنامهٔ امتیاز بر اساس یک ماه محاسبه می‌شود. کدام ماه را می‌خواهید؟"
    : rows.length && result.period ? `${title} در ${dateLabel(result.period)} (از ۱۲۰): ${rows.map(row =>
      `${row.entity} ${row.completeScore === null ? `امتیاز کامل ندارد، پوشش ${fmt(row.referenceGroups)} از ${fmt(row.totalGroups)} گروه` : fmt(row.completeScore)}`).join("، ")}.`
    : "برای فرد یا دورهٔ انتخابی، تارگت فروش ثبت‌شده پیدا نشد.";
  const widgets: AnalyticsWidget[] = rows.length ? [{
    type: "table", title,
    columns: [
      { key: "entity", label: "فرد یا شعبه", unit: "text" },
      { key: "complete", label: "امتیاز کامل", unit: "text" },
      { key: "provisional", label: "امتیاز قابل‌محاسبه", unit: "text" },
      { key: "coverage", label: "پوشش گروه", unit: "text" },
      ...(type === "visitor" ? [
        { key: "qty", label: "سهم تعداد از ۴۸", unit: "text" as const },
        { key: "rial", label: "سهم ریال از ۴۲", unit: "text" as const },
        { key: "acq", label: "سهم جذب از ۳۰", unit: "text" as const },
      ] : []),
    ],
    rows: rows.map(row => ({
      entity: row.center ? `${row.entity} · ${row.center}` : row.entity,
      complete: fmt(row.completeScore), provisional: fmt(row.provisionalScore), coverage: `${fmt(row.referenceGroups)} / ${fmt(row.totalGroups)}`,
      qty: fmt(row.quantityScore === null ? null : row.quantityScore * 0.4),
      rial: fmt(row.amountScore === null ? null : row.amountScore * 0.35),
      acq: fmt(row.acquisition?.score == null ? null : row.acquisition.score * 0.25),
    })),
  }] : [];
  const formula = type === "visitor" ? "۴۰٪ امتیاز تعداد + ۳۵٪ امتیاز ریال + ۲۵٪ امتیاز جذب"
    : "میانگین امتیاز گروه‌ها. وزن ریالی اکسسوری ۷۵٪ و سایر گروه‌ها ۵۰٪ است.";
  const caveats = ["مرجع ریالی از نرخ فروش هر واحد در سه ماه قبل ساخته می‌شود."];
  if (result.partial) caveats.push(`پوشش فروش دوره تا روز ${fmt(result.latestDay)} است.`);
  if (!result.sourceQuantity) caveats.push("این نسخه مقدار تعدادی استاندارد پلتفرم را دارد.");
  const response = present(question, title, reply, "sales.scorecard.complete", formula, result.source, widgets, result.period ?? undefined, caveats);
  if (context?.scope || !widgets.length) delete response.presentation.executionRecipe;
  return response;
}
