import type { AnalyticsPresentation } from "../analytics/presentation";

export interface OverviewKpi {
  label: string;
  value: string;
  trendPct: number | null;
  trendLabel: string | null;
}

export interface OverviewComparisonSide {
  label: string;
  value: string;
}

export interface OverviewComparison {
  label: string;
  a: OverviewComparisonSide;
  b: OverviewComparisonSide;
  insight: string;
}

export interface OverviewData {
  summary: string;
  kpis: OverviewKpi[];
  comparisons: OverviewComparison[];
  highlights: string[];
}

export type AnalysisTriggerSource = "startup" | "manual-refresh" | "watcher" | "scheduled-sync" | "manual-import" | "rollback";
export type AnalysisRunStatus = "pending" | "running" | "completed" | "failed";
export type AnalysisMode = "hybrid" | "local";

export interface DataChangeEvent {
  source: AnalysisTriggerSource;
  datasets: string[];
  actor: string;
  dataVersion?: string | null;
}

export interface AutomatedReport {
  key: "overview" | "sales" | "ecommerce" | "basket" | "targets" | "horeca" | "club" | "receivables" | "pnl" | "costs";
  title: string;
  presentation: AnalyticsPresentation;
}

export interface AutomatedAnalysisBundle {
  overview: OverviewData;
  reports: AutomatedReport[];
}

export interface AnalysisRun {
  id: string;
  status: AnalysisRunStatus;
  source: AnalysisTriggerSource;
  datasets: string[];
  actor: string;
  dataVersion: string | null;
  mode: AnalysisMode | null;
  overview: OverviewData | null;
  reports: AutomatedReport[];
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}
