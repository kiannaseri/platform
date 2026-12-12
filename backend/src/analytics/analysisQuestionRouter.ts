import type { AnalyticsPresentation } from "./presentation";
import { isForecastAnalysisQuestion } from "./forecastQuestionAgent";
import { isCalculationExplanationQuestion } from "../ai/conversationContext";

export type AnalysisDomain = "sales" | "receivables" | "targets" | "club" | "basket" | "horeca" | "ecommerce" | "pnl" | "dataHealth" | "alerts" | "forecast";
export type AnalysisMode = "forecast" | "formula" | "command" | "deterministic" | "interpretive" | "general";

export interface AnalysisQuestionPlan {
  mode: AnalysisMode;
  domains: AnalysisDomain[];
  requestParts: string[];
  requiresNarrative: boolean;
}

function normalize(value: string): string {
  return value.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

const DOMAIN_RULES: ReadonlyArray<{ domain: AnalysisDomain; pattern: RegExp }> = [
  { domain: "sales", pattern: /(فروش|فاکتور|محصول|کالا|مشتری|ویزیتور|بازاریاب|صندوق ?دار|مرکز فروش)/ },
  { domain: "receivables", pattern: /(مطالبات|وصول|بدهی|معوق|سررسید|چک برگشتی|dso)/ },
  { domain: "targets", pattern: /(تارگت|تحقق هدف|هدف فروش)/ },
  { domain: "club", pattern: /(باشگاه مشتریان|وفاداری|lrfm|امتیاز مشتری|رده وفاداری)/ },
  { domain: "basket", pattern: /(سبد خرید|هم.?خرید|محصول مکمل|چندمحصولی)/ },
  { domain: "horeca", pattern: /(هورکا|horeca)/ },
  { domain: "ecommerce", pattern: /(ایکامرس|ای ?کامرس|e-?commerce|فروش آنلاین)/ },
  { domain: "pnl", pattern: /(سود|زیان|حاشیه|هزینه|حقوق|بهای تمام|profit|loss|margin|pnl|p&l|roi)/i },
  { domain: "dataHealth", pattern: /(سلامت داده|کیفیت داده|تازگی داده|کامل بودن داده|داده ناقص)/ },
  { domain: "alerts", pattern: /(هشدار|ریسک|بحرانی|ناهنجاری)/ },
  { domain: "forecast", pattern: /(پیش ?بینی|آینده|ماه بعد|ماه آینده|برآورد)/ },
];

function detectDomains(text: string): AnalysisDomain[] {
  return DOMAIN_RULES.filter((item) => item.pattern.test(text)).map((item) => item.domain);
}

function detectRequestParts(text: string): string[] {
  const parts: string[] = [];
  if (/(چقدر|میزان|تعداد|مبلغ|نرخ|درصد|کدام|چه کسی|کیست|کیه)/.test(text)) parts.push("محاسبه/شناسایی");
  if (/(چرا|علت|دلیل|عامل|ریشه)/.test(text)) parts.push("چرایی/عامل");
  if (/(مقایسه|نسبت به|در برابر|روند|تغییر)/.test(text)) parts.push("مقایسه/روند");
  if (/(پیشنهاد|چه اقدام|چه کار|راهکار|تمرکز|اولویت)/.test(text)) parts.push("اقدام/پیشنهاد");
  if (/(نمودار|کارت|جدول|نمایش)/.test(text)) parts.push("ارائه تصویری");
  if (/(اگر|سناریو|فرض|چه می.?شود|چی می.?شه)/.test(text)) parts.push("سناریو");
  return [...new Set(parts)];
}

export function classifyAnalysisQuestion(message: string): AnalysisQuestionPlan {
  const text = normalize(message);
  const domains = detectDomains(text);
  const requestParts = detectRequestParts(text);
  if (isCalculationExplanationQuestion(message)) return { mode: "interpretive", domains, requestParts: [...requestParts, "منبع/روش محاسبه"], requiresNarrative: true };
  if (isForecastAnalysisQuestion(text)) return { mode: "forecast", domains, requestParts, requiresNarrative: true };
  if (/(حذف|فیلتر|بدون|به جز|مستثنی)/.test(text) && /(گزارش|داده|فروش|فاکتور|مرکز|محصول|کالا|کارمند|مشتری)/.test(text)) {
    return { mode: "command", domains, requestParts, requiresNarrative: false };
  }
  if (/(فرمول|محاسبه کن|حساب کن|حاصل|تقسیم|ضرب|منهای|تفریق|بعلاوه|به علاوه|کسر .* از|نسبت .* به|به ازای|درصد تغییر)/.test(text)) {
    return { mode: "formula", domains, requestParts, requiresNarrative: false };
  }
  const interpretive = /(چرا|علت|دلیل|عامل|ریشه|پیشنهاد|چه اقدام|چه کار|راهکار|تمرکز|اولویت|ریسک|فرصت|سناریو|اگر|تحلیل کن|بررسی کن|ارزیابی کن)/.test(text)
    || requestParts.length >= 3
    || /(?:مدل زبانی|هوش مصنوعی).*(?:جواب|پاسخ|توضیح)|(?:جواب|پاسخ|توضیح).*(?:مدل زبانی|هوش مصنوعی)/.test(text);
  if (interpretive && domains.length) return { mode: "interpretive", domains, requestParts, requiresNarrative: true };
  if (domains.length) return { mode: "deterministic", domains, requestParts, requiresNarrative: false };
  return { mode: "general", domains, requestParts, requiresNarrative: true };
}

export function presentationEvidenceContext(value: AnalyticsPresentation): string {
  const widgets = value.widgets.slice(0, 12).map((widget) => {
    if (widget.type === "kpi") return { type: widget.type, metricId: widget.metricId, title: widget.title, value: widget.value, unit: widget.unit, trendPct: widget.trendPct ?? null, trendLabel: widget.trendLabel };
    if (widget.type === "chart") return { type: widget.type, title: widget.title, labels: widget.labels.slice(0, 20), series: widget.series.map((series) => ({ metricId: series.metricId, name: series.name, unit: series.unit, values: series.values.slice(0, 20) })) };
    if (widget.type === "table") return { type: widget.type, title: widget.title, columns: widget.columns, rows: widget.rows.slice(0, 20) };
    return { type: widget.type, title: widget.title, text: widget.text, tone: widget.tone };
  });
  const payload = {
    title: value.title,
    summary: value.summary.slice(0, 4000),
    source: value.sourceLabel,
    generatedAt: value.generatedAt,
    appliedContext: value.appliedContext,
    queryContext: value.queryContext,
    widgets,
    formulas: value.explainability.evidence.map((item) => ({ label: item.label, formula: item.formula, source: item.source, asOf: item.asOf })),
    caveats: value.explainability.caveats.slice(0, 12).map(item => item.slice(0, 600)),
    truncated: value.widgets.length > widgets.length,
  };
  // Never cut a JSON string mid-row. Scope and caveats must survive large tables.
  while (JSON.stringify(payload).length > 15500 && payload.widgets.length) { payload.widgets.pop(); payload.truncated = true; }
  return JSON.stringify(payload);
}
