import { getMetricDefinition } from "./metricCatalog";

export type AnalysisTopic = "overview" | "sales" | "receivables" | "pnl" | "finance" | "hr" | "inventory";

export interface AnalyticsSnapshot {
  generatedAt: string;
  sales: {
    netAmount: number;
    quantity?: number;
    invoiceCount: number;
    previousNetAmount: number;
    monthly: { label: string; value: number }[];
  };
  receivables: { unpaidAmount: number; collectionRatePct: number };
  pnl?: { netSales: number; netProfit: number; previousNetProfit: number; netMarginPct: number };
  finance: { cashBalance: number; roiPct: number; budgetAchievementPct: number };
  hr: { headcount: number; monthly: { label: string; value: number }[] };
  inventory: { sellableQty: number; reservedQty: number };
}

export interface AnalysisIntent {
  topic: AnalysisTopic;
  wantsChart: boolean;
  wantsKpi: boolean;
}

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

export interface ExplainabilityEvidence {
  metricId: string;
  label: string;
  definition: string;
  formula: string;
  source: string;
  asOf: string;
}

export interface AnalyticsPresentation {
  id: string;
  topic: AnalysisTopic;
  title: string;
  summary: string;
  generatedAt: string;
  sourceLabel: string;
  executionRecipe?: { kind: "query" | "formula" | "composite" | "semantic" | "report"; question: string; plan?: Record<string, unknown>; scope?: import("../ai/pageContext").PageCalculationContext };
  appliedContext?: { period: string; filters: string[]; dataVersion?: string | null };
  widgets: AnalyticsWidget[];
  explainability: {
    method: "deterministic-metrics";
    evidence: ExplainabilityEvidence[];
    caveats: string[];
  };
  queryContext?: {
    operation: "calculate" | "filter" | "exclude";
    metric: "rial" | "quantity";
    filters: Array<{ dimension: string; label: string; value: string; mode: "include" | "exclude" }>;
    sourceDataMutated: false;
  };
}

function containsAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

export function detectAnalysisIntent(message: string): AnalysisIntent {
  const text = message.trim().toLowerCase();
  let topic: AnalysisTopic = "overview";
  if (containsAny(text, ["فروش", "فاکتور", "مشتری"])) topic = "sales";
  else if (containsAny(text, ["مطالبات", "وصول", "بدهی", "سررسید"])) topic = "receivables";
  else if (containsAny(text, ["سود", "زیان", "حاشیه"])) topic = "pnl";
  else if (containsAny(text, ["نقدینگی", "بودجه", "مالی", "سرمایه", "roi"])) topic = "finance";
  else if (containsAny(text, ["پرسنل", "کارمند", "منابع انسانی", "سرانه"])) topic = "hr";
  else if (containsAny(text, ["انبار", "موجودی", "کالا", "رزرو"])) topic = "inventory";
  return {
    topic,
    wantsChart: containsAny(text, ["نمودار", "روند", "مقایسه", "نمایش"]),
    wantsKpi: containsAny(text, ["kpi", "شاخص", "کارت", "وضعیت", "چقدر", "میزان"]) || topic === "overview",
  };
}

function pctChange(current: number, previous: number): number | null {
  return previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100;
}

function overviewWidgets(snapshot: AnalyticsSnapshot): AnalyticsWidget[] {
  const widgets: AnalyticsWidget[] = [
    {
      type: "kpi",
      metricId: "sales.net_amount",
      title: "فروش خالص",
      value: snapshot.sales.netAmount,
      unit: "rial",
      trendPct: pctChange(snapshot.sales.netAmount, snapshot.sales.previousNetAmount),
      trendLabel: "نسبت به دوره قبل",
    },
    { type: "kpi", metricId: "receivables.unpaid_amount", title: "مطالبات باز", value: snapshot.receivables.unpaidAmount, unit: "rial" },
    { type: "kpi", metricId: "receivables.collection_rate", title: "نرخ وصول", value: snapshot.receivables.collectionRatePct, unit: "percent" },
  ];
  if (snapshot.pnl) {
    widgets.splice(1, 0,
      { type: "kpi", metricId: "pnl.net_profit", title: "سود خالص", value: snapshot.pnl.netProfit, unit: "rial", trendPct: pctChange(snapshot.pnl.netProfit, snapshot.pnl.previousNetProfit), trendLabel: "نسبت به دوره قبل" },
      { type: "kpi", metricId: "pnl.net_margin", title: "حاشیه سود خالص", value: snapshot.pnl.netMarginPct, unit: "percent" },
    );
  }
  return widgets;
}

export function buildPresentation(message: string, snapshot: AnalyticsSnapshot): AnalyticsPresentation {
  const intent = detectAnalysisIntent(message);
  let title = "نبض مدیریتی سازمان";
  let summary = "تصویری یکپارچه از مهم‌ترین شاخص‌های عملیاتی و مالی بر پایه آخرین داده منتشرشده.";
  let widgets = overviewWidgets(snapshot);

  if (intent.topic === "sales") {
    const quantityMode = containsAny(message.toLowerCase(), ["تعداد", "تعدادی", "واحد"]);
    title = "تحلیل پویا فروش";
    const growth = pctChange(snapshot.sales.netAmount, snapshot.sales.previousNetAmount);
    summary = growth === null
      ? "فروش جاری و روند ماهانه بر پایه داده قطعی فاکتورها نمایش داده شده است."
      : `فروش جاری نسبت به دوره قبل ${Math.abs(growth).toFixed(1)} درصد ${growth >= 0 ? "رشد" : "کاهش"} داشته است.`;
    widgets = [
      quantityMode
        ? { type: "kpi", metricId: "sales.quantity", title: "فروش تعدادی", value: snapshot.sales.quantity ?? 0, unit: "count" }
        : { type: "kpi", metricId: "sales.net_amount", title: "فروش خالص", value: snapshot.sales.netAmount, unit: "rial", trendPct: growth, trendLabel: "نسبت به دوره قبل" },
      { type: "kpi", metricId: "sales.invoice_count", title: "تعداد فاکتور", value: snapshot.sales.invoiceCount, unit: "count" },
      {
        type: "chart",
        chartType: "line",
        title: "روند ماهانه فروش",
        labels: snapshot.sales.monthly.map((point) => point.label),
        series: [{ metricId: quantityMode ? "sales.quantity" : "sales.net_amount", name: quantityMode ? "فروش تعدادی" : "فروش خالص", values: snapshot.sales.monthly.map((point) => point.value), unit: quantityMode ? "count" : "rial" }],
      },
    ];
  } else if (intent.topic === "receivables") {
    title = "سلامت وصول مطالبات";
    summary = "مانده باز و نرخ وصول، بدون محاسبه مدل زبانی و مستقیماً از داده حساب‌ها استخراج شده‌اند.";
    widgets = [
      { type: "kpi", metricId: "receivables.unpaid_amount", title: "مطالبات باز", value: snapshot.receivables.unpaidAmount, unit: "rial" },
      { type: "kpi", metricId: "receivables.collection_rate", title: "نرخ وصول", value: snapshot.receivables.collectionRatePct, unit: "percent" },
      { type: "insight", title: "برداشت مدیریتی", text: snapshot.receivables.collectionRatePct >= 80 ? "نرخ وصول در محدوده مناسب قرار دارد." : "نرخ وصول نیازمند پیگیری مشتریان با مانده و سن بدهی بالاتر است.", tone: snapshot.receivables.collectionRatePct >= 80 ? "positive" : "warning" },
    ];
  } else if (intent.topic === "pnl" && snapshot.pnl) {
    const profitGrowth = pctChange(snapshot.pnl.netProfit, snapshot.pnl.previousNetProfit);
    title = "سود و زیان مدیریتی";
    summary = profitGrowth === null
      ? "سود خالص و حاشیه سود از آخرین دوره منتشرشده محاسبه شده‌اند."
      : `سود خالص نسبت به دوره قبل ${Math.abs(profitGrowth).toFixed(1)} درصد ${profitGrowth >= 0 ? "رشد" : "کاهش"} داشته است.`;
    widgets = [
      { type: "kpi", metricId: "pnl.net_profit", title: "سود خالص", value: snapshot.pnl.netProfit, unit: "rial", trendPct: profitGrowth, trendLabel: "نسبت به دوره قبل" },
      { type: "kpi", metricId: "pnl.net_margin", title: "حاشیه سود خالص", value: snapshot.pnl.netMarginPct, unit: "percent" },
      { type: "kpi", metricId: "pnl.net_sales", title: "فروش خالص سود و زیان", value: snapshot.pnl.netSales, unit: "rial" },
      { type: "insight", title: "برداشت مدیریتی", text: snapshot.pnl.netProfit >= 0 ? "آخرین دوره سودده ثبت شده است." : "آخرین دوره زیان‌ده است و نیاز به بررسی هزینه و بهای تمام‌شده دارد.", tone: snapshot.pnl.netProfit >= 0 ? "positive" : "warning" },
    ];
  } else if (intent.topic === "finance") {
    title = "نمای مالی و بودجه";
    const financeAvailable = snapshot.finance.cashBalance !== 0 || snapshot.finance.roiPct !== 0 || snapshot.finance.budgetAchievementPct !== 0;
    summary = financeAvailable
      ? "نقدینگی، بازده سرمایه و تحقق بودجه بر پایه آخرین دوره مالی منتشرشده."
      : "داده مستقل نقدینگی، بازده سرمایه و بودجه در منبع یکپارچه فعلی موجود نیست.";
    widgets = financeAvailable ? [
        { type: "kpi", metricId: "finance.cash_balance", title: "مانده نقد", value: snapshot.finance.cashBalance, unit: "rial" },
        { type: "kpi", metricId: "finance.roi", title: "بازده سرمایه", value: snapshot.finance.roiPct, unit: "percent" },
        { type: "kpi", metricId: "finance.budget_achievement", title: "تحقق بودجه", value: snapshot.finance.budgetAchievementPct, unit: "percent" },
      ] : [{ type: "insight", title: "داده ناکافی", text: "داده معتبر این شاخص‌ها در management.db موجود نیست؛ مقدار صفر به‌عنوان عملکرد واقعی نمایش داده نمی‌شود.", tone: "neutral" }];
  } else if (intent.topic === "hr") {
    title = "سرمایه انسانی";
    const hrAvailable = snapshot.hr.headcount !== 0 || snapshot.hr.monthly.length > 0;
    summary = hrAvailable ? "تعداد نیروی فعال و روند تغییر ظرفیت سازمان بر پایه داده منابع انسانی." : "داده منابع انسانی در منبع یکپارچه فعلی موجود نیست.";
    widgets = hrAvailable ? [
      { type: "kpi", metricId: "hr.headcount", title: "تعداد کارکنان", value: snapshot.hr.headcount, unit: "count" },
      { type: "chart", chartType: "line", title: "روند تعداد کارکنان", labels: snapshot.hr.monthly.map((point) => point.label), series: [{ metricId: "hr.headcount", name: "تعداد کارکنان", values: snapshot.hr.monthly.map((point) => point.value), unit: "count" }] },
    ] : [{ type: "insight", title: "داده ناکافی", text: "داده معتبر منابع انسانی در management.db موجود نیست؛ مقدار صفر به‌عنوان تعداد واقعی نمایش داده نمی‌شود.", tone: "neutral" }];
  } else if (intent.topic === "inventory") {
    title = "وضعیت موجودی قابل فروش";
    const inventoryAvailable = snapshot.inventory.sellableQty !== 0 || snapshot.inventory.reservedQty !== 0;
    summary = inventoryAvailable ? "موجودی قابل فروش و رزروشده به‌صورت قطعی از آخرین عکس انبار محاسبه شده‌اند." : "داده انبار در منبع یکپارچه فعلی موجود نیست.";
    widgets = inventoryAvailable ? [
      { type: "kpi", metricId: "inventory.sellable_qty", title: "موجودی قابل فروش", value: snapshot.inventory.sellableQty, unit: "count" },
      { type: "kpi", metricId: "inventory.reserved_qty", title: "موجودی رزروشده", value: snapshot.inventory.reservedQty, unit: "count" },
      { type: "chart", chartType: "donut", title: "ترکیب موجودی", labels: ["قابل فروش", "رزروشده"], series: [{ metricId: "inventory.sellable_qty", name: "موجودی", values: [snapshot.inventory.sellableQty, snapshot.inventory.reservedQty], unit: "count" }] },
    ] : [{ type: "insight", title: "داده ناکافی", text: "داده معتبر انبار در management.db موجود نیست؛ مقدار صفر به‌عنوان موجودی واقعی نمایش داده نمی‌شود.", tone: "neutral" }];
  }

  const metricIds = [...new Set(widgets.flatMap((widget) => {
    if (widget.type === "kpi") return [widget.metricId];
    if (widget.type === "chart") return widget.series.map((series) => series.metricId);
    return [];
  }))];
  const evidence = metricIds.flatMap((metricId) => {
    const metric = getMetricDefinition(metricId);
    return metric ? [{
      metricId: metric.id,
      label: metric.label,
      definition: metric.description,
      formula: metric.formula,
      source: metric.source,
      asOf: snapshot.generatedAt,
    }] : [];
  });

  return {
    id: `analysis-${Date.now()}`,
    topic: intent.topic,
    title,
    summary,
    generatedAt: snapshot.generatedAt,
    sourceLabel: "داده تأییدشده داشبورد",
    widgets,
    explainability: {
      method: "deterministic-metrics",
      evidence,
      caveats: [
        "اعداد و نمودارها با قواعد قطعی از داده محاسبه می‌شوند؛ مدل زبانی اجازه ساخت یا تغییر عدد را ندارد.",
        "تفسیر متنی پیشنهاد مدیریتی است و باید همراه منبع، فرمول و زمان داده خوانده شود.",
      ],
    },
  };
}
