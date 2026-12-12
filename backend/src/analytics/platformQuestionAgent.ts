import type Database from "better-sqlite3";
import type { AppRole } from "../security/authorization";
import { canReadPnl } from "../security/analyticsAccess";
import { gatherDataHealthReport } from "./dataHealthSource";
import type { AnalyticsWidget, TableWidget } from "./presentation";
import type { SemanticCalculationResult } from "./semanticMeasureAgent";

function baseResult(title: string, summary: string, widgets: AnalyticsWidget[], measures: string[], caveats: string[]): SemanticCalculationResult {
  const generatedAt = new Date().toISOString();
  return { reply: summary, measures, dimension: null, presentation: {
    id: `platform-${Date.now()}`, topic: "overview", title, summary, generatedAt, sourceLabel: "موتور قطعی عملیاتی TeaShop", widgets,
    explainability: { method: "deterministic-metrics", evidence: measures.map((metricId) => ({ metricId, label: metricId, definition: "محاسبه مستقیم از داده یکپارچه فعال.", formula: "deterministic query", source: "management.db", asOf: generatedAt })), caveats },
  } };
}

export function buildOperationalAlertsAnalysis(db: Database.Database): SemanticCalculationResult {
  const risky = db.prepare(`SELECT COUNT(DISTINCT COALESCE(customer_code, customer_name)) AS customers,
    COALESCE(SUM(amount_unpaid),0) AS amount FROM receivables WHERE amount_unpaid > 0 AND debt_age_days > 90`).get() as { customers: number; amount: number };
  const periods = db.prepare(`SELECT year_jalali AS year, month_num AS month FROM sales_lines
    GROUP BY year_jalali, month_num ORDER BY year_jalali DESC, month_num DESC LIMIT 2`).all() as Array<{ year: number; month: number }>;
  let declines: Array<{ employee: string; growthPct: number }> = [];
  if (periods.length === 2) {
    const [latest, previous] = periods;
    const rows = db.prepare(`SELECT employee,
      SUM(CASE WHEN year_jalali=@ly AND month_num=@lm THEN net_amount ELSE 0 END) AS currentAmount,
      SUM(CASE WHEN year_jalali=@py AND month_num=@pm THEN net_amount ELSE 0 END) AS previousAmount
      FROM sales_lines WHERE TRIM(COALESCE(employee,'')) <> '' GROUP BY employee`).all({ ly: latest.year, lm: latest.month, py: previous.year, pm: previous.month }) as Array<{ employee: string; currentAmount: number; previousAmount: number }>;
    declines = rows.filter((row) => row.previousAmount > 0).map((row) => ({ employee: row.employee, growthPct: ((row.currentAmount - row.previousAmount) / row.previousAmount) * 100 }))
      .filter((row) => row.growthPct < -25).sort((a, b) => a.growthPct - b.growthPct);
  }
  const customerTotals = db.prepare(`SELECT COALESCE(customer_code, customer_name) AS customer, SUM(net_amount) AS amount
    FROM sales_lines GROUP BY COALESCE(customer_code, customer_name) ORDER BY amount DESC`).all() as Array<{ customer: string; amount: number }>;
  const totalSales = customerTotals.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const top5Share = totalSales > 0 ? customerTotals.slice(0, 5).reduce((sum, row) => sum + Number(row.amount || 0), 0) / totalSales * 100 : 0;
  const identity = db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN TRIM(COALESCE(customer_name,''))='' OR TRIM(COALESCE(product_name,''))='' THEN 1 ELSE 0 END) AS missing FROM sales_lines`).get() as { total: number; missing: number };
  const missingPct = identity.total > 0 ? identity.missing / identity.total * 100 : 0;
  const rows: Array<Record<string, string | number | null>> = [
    { category: "مطالبات", alert: "مطالبات بیش از ۹۰ روز", severity: risky.customers > 0 ? "بحرانی" : "عادی", value: risky.customers, detail: `${Number(risky.amount).toLocaleString("fa-IR")} ریال مانده` },
    { category: "فروش", alert: "همکاران با افت بیش از ۲۵٪", severity: declines.length > 0 ? "هشدار" : "عادی", value: declines.length, detail: declines.slice(0, 5).map((row) => `${row.employee}: ${Math.abs(row.growthPct).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ افت`).join("، ") || "موردی نیست" },
    { category: "تمرکز", alert: "سهم پنج مشتری برتر", severity: top5Share >= 35 ? "هشدار" : "عادی", value: top5Share, detail: `${top5Share.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ از فروش` },
    { category: "کیفیت داده", alert: "ردیف فاقد نام مشتری یا محصول", severity: missingPct > 0.5 ? "هشدار" : "عادی", value: missingPct, detail: `${missingPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪ ردیف‌ها` },
  ];
  const table: TableWidget = { type: "table", title: "هشدارهای عملیاتی", columns: [
    { key: "category", label: "حوزه", unit: "text" }, { key: "alert", label: "هشدار", unit: "text" },
    { key: "severity", label: "شدت", unit: "text" }, { key: "detail", label: "جزئیات", unit: "text" },
  ], rows };
  const summary = `هشدارهای فعال: ${risky.customers.toLocaleString("fa-IR")} مشتری با مطالبه بیش از ۹۰ روز، ${declines.length.toLocaleString("fa-IR")} همکار با افت فروش بیش از ۲۵٪، سهم پنج مشتری برتر ${top5Share.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ و نقص شناسه ${missingPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪.`;
  return baseResult("هشدارهای عملیاتی", summary, [
    { type: "kpi", metricId: "alerts.risky_debtors", title: "مطالبات پرریسک", value: risky.customers, unit: "count" },
    { type: "kpi", metricId: "alerts.sales_declines", title: "افت فروش شدید", value: declines.length, unit: "count" },
    { type: "kpi", metricId: "alerts.top5_share", title: "تمرکز پنج مشتری برتر", value: top5Share, unit: "percent" }, table,
  ], ["alerts.risky_debtors", "alerts.sales_declines", "alerts.top5_share"], ["هشدارها نشانه نیاز به بررسی‌اند و به‌تنهایی علت ریشه‌ای را اثبات نمی‌کنند."]);
}

export function buildDataHealthAnalysis(role: AppRole): SemanticCalculationResult {
  const report = gatherDataHealthReport();
  const datasets = report.datasets.filter((item) => canReadPnl(role) || !/^pnl/.test(item.id));
  const score = datasets.length ? datasets.reduce((sum, item) => sum + item.score, 0) / datasets.length : 0;
  const table: TableWidget = { type: "table", title: "سلامت منابع داده", columns: [
    { key: "label", label: "منبع", unit: "text" }, { key: "score", label: "امتیاز", unit: "count" },
    { key: "status", label: "وضعیت", unit: "text" }, { key: "latestPeriod", label: "آخرین دوره", unit: "text" },
    { key: "issues", label: "مسائل", unit: "text" },
  ], rows: datasets.map((item) => ({ label: item.label, score: item.score, status: item.status, latestPeriod: item.latestPeriod,
    issues: item.checks.filter((check) => check.status !== "healthy").map((check) => check.detail).join("؛ ") || "بدون مسئله مهم" })) };
  const summary = `امتیاز سلامت ${datasets.length.toLocaleString("fa-IR")} منبع مجاز این حساب ${score.toLocaleString("fa-IR", { maximumFractionDigits: 0 })} از ۱۰۰ است؛ ${datasets.filter((item) => item.status === "critical").length.toLocaleString("fa-IR")} منبع بحرانی و ${datasets.filter((item) => item.status === "warning").length.toLocaleString("fa-IR")} منبع هشدار دارد.`;
  return baseResult("مرکز سلامت داده", summary, [{ type: "kpi", metricId: "data_health.score", title: "امتیاز سلامت داده", value: score, unit: "count" }, table], ["data_health.score"], ["امتیاز فقط از منابع قابل مشاهده برای نقش فعلی محاسبه شده است."]);
}
export function tryBuildPlatformAnalysis(message: string, db: Database.Database, role: AppRole): SemanticCalculationResult | null {
  const text = message.replace(/ي/g, "ی").replace(/ك/g, "ک").toLowerCase();
  if (/(سلامت داده|کیفیت داده|تازگی داده|داده ناقص|کامل بودن داده)/.test(text)) return buildDataHealthAnalysis(role);
  if (/(هشدار|ریسک|بحرانی|ناهنجاری)/.test(text)) return buildOperationalAlertsAnalysis(db);
  return null;
}
