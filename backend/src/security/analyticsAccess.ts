import type { AnalyticsPresentation } from "../analytics/presentation";
import type { OverviewData } from "../ai/analysisTypes";
import type { AnalysisRun } from "../ai/analysisTypes";
import type { AppRole } from "./authorization";

export const ADMIN_PNL_DENIED_REPLY = "این حساب به گزارش‌ها و تحلیل‌های سود و زیان دسترسی ندارد.";

const PNL_PATTERN = /(سود|زیان|حاشیه\s*(?:سود)?|بهای\s*تمام|هزینه|مخارج|حقوق|پرسود|کم.?سود|بازده\s*(?:سرمایه|مالی|محصول|کالا)|نرخ\s*بازگشت\s*سرمایه|profit|loss|margin|cost|payroll|roi|p\s*&\s*l|pnl)/iu;
const PNL_ID_PATTERN = /(^|[._/-])(pnl|profit|loss|margin|cost|payroll|roi)([._/-]|$)/iu;

export function isPnlIntent(value: string): boolean { return PNL_PATTERN.test(value); }
export function canReadPnl(role: AppRole): boolean { return role === "owner"; }

export function scopeChatHistory<T extends { text: string }>(history: readonly T[], role: AppRole): T[] {
  return canReadPnl(role) ? [...history] : history.filter((turn) => !isPnlIntent(turn.text));
}

function presentationIsSensitive(value: AnalyticsPresentation): boolean {
  if (value.executionRecipe && PNL_PATTERN.test(JSON.stringify(value.executionRecipe))) return true;
  if (value.topic === "pnl") return true;
  if (PNL_PATTERN.test(`${value.title} ${value.summary} ${value.sourceLabel}`)) return true;
  return value.widgets.some((widget) => {
    if (PNL_PATTERN.test(widget.title)) return true;
    if (widget.type === "kpi") return PNL_ID_PATTERN.test(widget.metricId);
    if (widget.type === "chart") return widget.series.some((series) => PNL_ID_PATTERN.test(series.metricId) || PNL_PATTERN.test(series.name));
    return false;
  }) || value.explainability.evidence.some((item) => PNL_ID_PATTERN.test(item.metricId) || PNL_PATTERN.test(`${item.label} ${item.source}`));
}
export function scopePresentation(value: AnalyticsPresentation, role: AppRole): AnalyticsPresentation | null {
  return canReadPnl(role) || !presentationIsSensitive(value) ? value : null;
}
export function scopeOverview(value: OverviewData, role: AppRole): OverviewData {
  if (canReadPnl(role)) return value;
  const safe = (text: string) => !PNL_PATTERN.test(text);
  return {
    summary: safe(value.summary) ? value.summary : "خلاصه مدیریتی بر پایه آخرین داده منتشرشده تهیه شده است.",
    kpis: value.kpis.filter((item) => safe(`${item.label} ${item.trendLabel ?? ""}`)),
    comparisons: value.comparisons.filter((item) => safe(`${item.label} ${item.a.label} ${item.b.label} ${item.insight}`)),
    highlights: value.highlights.filter(safe),
  };
}

export function scopeAnalysisRun(value: AnalysisRun | null, role: AppRole): AnalysisRun | null {
  if (!value || canReadPnl(role)) return value;
  return {
    ...value,
    datasets: value.datasets.filter((item) => !/(pnl|profit|margin|cost|payroll)/i.test(item)),
    overview: value.overview ? scopeOverview(value.overview, role) : null,
    reports: value.reports.filter((item) => item.key !== "pnl" && item.key !== "costs").flatMap((item) => {
      const presentation = scopePresentation(item.presentation, role);
      return presentation ? [{ ...item, presentation }] : [];
    }),
  };
}
