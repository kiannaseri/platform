export interface KpiWidget {
  type: "kpi";
  metricId: string;
  title: string;
  value: number;
  unit: "rial" | "percent" | "count";
  trendPct?: number | null;
  trendLabel?: string;
}

export interface ChartWidget {
  type: "chart";
  chartType: "line" | "bar" | "donut";
  title: string;
  labels: string[];
  series: { metricId: string; name: string; values: number[]; unit: "rial" | "percent" | "count" }[];
}

export interface InsightWidget {
  type: "insight";
  title: string;
  text: string;
  tone: "positive" | "warning" | "neutral";
}

export interface TableWidget {
  type: "table";
  title: string;
  columns: Array<{
    key: string;
    label: string;
    unit?: "rial" | "percent" | "count" | "text";
  }>;
  rows: Array<Record<string, string | number | null>>;
}

export type AnalyticsWidget = KpiWidget | ChartWidget | InsightWidget | TableWidget;

export interface AnalyticsPresentation {
  id: string;
  topic: "overview" | "sales" | "receivables" | "pnl" | "finance" | "hr" | "inventory";
  title: string;
  summary: string;
  generatedAt: string;
  sourceLabel: string;
  executionRecipe?: { kind: "query" | "formula" | "composite" | "semantic"; question: string; plan?: Record<string, unknown> };
  appliedContext?: { period: string; filters: string[]; dataVersion?: string | null };
  widgets: AnalyticsWidget[];
  explainability: {
    method: "deterministic-metrics";
    evidence: Array<{
      metricId: string;
      label: string;
      definition: string;
      formula: string;
      source: string;
      asOf: string;
    }>;
    caveats: string[];
  };
  queryContext?: {
    operation: "calculate" | "filter" | "exclude";
    metric: "rial" | "quantity";
    filters: Array<{ dimension: string; label: string; value: string; mode: "include" | "exclude" }>;
    sourceDataMutated: false;
  };
}
