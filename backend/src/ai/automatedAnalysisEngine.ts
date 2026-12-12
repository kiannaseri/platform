import type { AnalyticsPresentation, AnalyticsSnapshot } from "../analytics/presentation";
import type { AnalysisEngine } from "./analysisAgent";
import type { AnalysisMode, AutomatedReport, OverviewData } from "./analysisTypes";

interface AutomatedAnalysisEngineDependencies {
  generateOverview: () => Promise<OverviewData | { error: string }>;
  gatherSnapshot: () => AnalyticsSnapshot;
  buildPresentation: (message: string, snapshot: AnalyticsSnapshot) => AnalyticsPresentation;
  buildSemanticPresentation?: (message: string) => AnalyticsPresentation | null;
  resolveMode: () => AnalysisMode;
  loadPreviousReports?: () => AutomatedReport[];
}

const REPORT_REQUESTS: { key: AutomatedReport["key"]; title: string; prompt: string; datasets: string[] }[] = [
  { key: "overview", title: "گزارش مدیریتی", prompt: "وضعیت کلی سازمان، KPIها و کارت‌های مدیریتی", datasets: ["all"] },
  { key: "sales", title: "گزارش فروش", prompt: "تحلیل نمودار روند فروش و KPIهای فروش", datasets: ["sales"] },
  { key: "ecommerce", title: "گزارش ایکامرس", prompt: "فروش و روند ایکامرس را تحلیل کن", datasets: ["sales"] },
  { key: "basket", title: "تحلیل سبد خرید", prompt: "سبد خرید و نرخ سبد چندمحصولی را تحلیل کن", datasets: ["sales"] },
  { key: "targets", title: "تحقق تارگت‌ها", prompt: "تحقق تارگت را به تفکیک مسئول تحلیل کن", datasets: ["sales", "targets"] },
  { key: "horeca", title: "وضعیت مشتریان هورکا", prompt: "وضعیت مشتریان هورکا را تحلیل کن", datasets: ["sales"] },
  { key: "club", title: "باشگاه مشتریان", prompt: "باشگاه مشتریان، نرخ تکرار خرید و نگهداشت را تحلیل کن", datasets: ["club"] },
  { key: "receivables", title: "گزارش مطالبات", prompt: "تحلیل مطالبات، نرخ وصول و هشدارهای بدهی", datasets: ["receivables"] },
  { key: "pnl", title: "گزارش سود و زیان", prompt: "تحلیل سود و زیان، سود خالص و حاشیه سود", datasets: ["pnl"] },
  { key: "costs", title: "هزینه، حقوق و بهای تمام‌شده", prompt: "هزینه، حقوق و بهای تمام‌شده را تحلیل کن", datasets: ["pnl"] },
];

export function createAutomatedAnalysisEngine(deps: AutomatedAnalysisEngineDependencies): AnalysisEngine {
  return {
    async generate(event) {
      const snapshot = deps.gatherSnapshot();
      const overviewResult = await deps.generateOverview();
      if ("error" in overviewResult) throw new Error("overview generation failed");
      const changed = new Set(event.datasets);
      const rebuildAll = changed.has("all") || changed.size === 0;
      const previous = new Map((deps.loadPreviousReports?.() ?? []).map((report) => [report.key, report]));
      const reports = REPORT_REQUESTS.map(({ key, title, prompt, datasets }) => {
        const cached = previous.get(key);
        const shouldRebuild = key === "overview" || rebuildAll || datasets.some((dataset) => changed.has(dataset)) || !cached;
        if (!shouldRebuild && cached) return cached;
        return {
          key,
          title,
          presentation: deps.buildSemanticPresentation?.(prompt) ?? deps.buildPresentation(prompt, snapshot),
        };
      });
      return { bundle: { overview: overviewResult, reports }, mode: deps.resolveMode() };
    },
  };
}
