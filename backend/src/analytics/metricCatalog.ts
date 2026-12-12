export interface MetricDefinition {
  id: string;
  label: string;
  domain: "sales" | "receivables" | "pnl" | "finance" | "hr" | "inventory";
  unit: "rial" | "percent" | "count";
  aggregation: "sum" | "count_distinct" | "ratio" | "latest";
  allowedDimensions: readonly string[];
  official: boolean;
  description: string;
  formula: string;
  source: string;
}

const METRICS: MetricDefinition[] = [
  { id: "sales.net_amount", label: "فروش خالص", domain: "sales", unit: "rial", aggregation: "sum", allowedDimensions: ["month", "sales_center", "province"], official: true, description: "جمع مبلغ خالص ردیف‌های فروش در آخرین دوره", formula: "SUM(net_amount) در آخرین year_jalali/month_num", source: "management.db / sales_lines" },
  { id: "sales.invoice_count", label: "تعداد فاکتور", domain: "sales", unit: "count", aggregation: "count_distinct", allowedDimensions: ["month", "sales_center"], official: true, description: "تعداد یکتای فاکتور در آخرین دوره", formula: "COUNT(DISTINCT invoice_key) در آخرین year_jalali/month_num", source: "management.db / sales_lines" },
  { id: "receivables.unpaid_amount", label: "مطالبات باز", domain: "receivables", unit: "rial", aggregation: "sum", allowedDimensions: ["branch", "customer", "aging_bucket"], official: true, description: "جمع مبلغ پرداخت‌نشده فاکتورها", formula: "SUM(amount_unpaid)", source: "management.db / receivables" },
  { id: "receivables.collection_rate", label: "نرخ وصول", domain: "receivables", unit: "percent", aggregation: "ratio", allowedDimensions: ["branch", "month"], official: true, description: "مبلغ وصول‌شده تقسیم بر مبلغ فاکتورشده", formula: "SUM(amount_paid) / SUM(invoice_net_amount) × 100", source: "management.db / receivables" },
  { id: "pnl.net_sales", label: "فروش خالص سود و زیان", domain: "pnl", unit: "rial", aggregation: "latest", allowedDimensions: ["month"], official: true, description: "فروش خالص آخرین دوره سود و زیان", formula: "amount_rial WHERE item_key = 'net_sales' AND latest(month_seq)", source: "management.db / pnl_summary" },
  { id: "pnl.net_profit", label: "سود خالص", domain: "pnl", unit: "rial", aggregation: "latest", allowedDimensions: ["month"], official: true, description: "سود یا زیان خالص آخرین دوره", formula: "amount_rial WHERE item_key = 'net_profit' AND latest(month_seq)", source: "management.db / pnl_summary" },
  { id: "pnl.net_margin", label: "حاشیه سود خالص", domain: "pnl", unit: "percent", aggregation: "ratio", allowedDimensions: ["month"], official: true, description: "سود خالص تقسیم بر فروش خالص", formula: "net_profit / net_sales × 100", source: "management.db / pnl_summary" },
  { id: "finance.cash_balance", label: "مانده نقد", domain: "finance", unit: "rial", aggregation: "latest", allowedDimensions: ["month"], official: true, description: "مانده نقد ثبت‌شده در آخرین دوره", formula: "cash_balance_rial در آخرین month_seq", source: "finance.db / finance_monthly" },
  { id: "finance.roi", label: "بازده سرمایه", domain: "finance", unit: "percent", aggregation: "latest", allowedDimensions: ["month"], official: true, description: "نرخ بازگشت سرمایه دوره", formula: "roi_pct در آخرین month_seq", source: "finance.db / finance_monthly" },
  { id: "finance.budget_achievement", label: "تحقق بودجه", domain: "finance", unit: "percent", aggregation: "ratio", allowedDimensions: ["month"], official: true, description: "عملکرد واقعی تقسیم بر هدف بودجه", formula: "budget_actual_rial / budget_target_rial × 100", source: "finance.db / finance_monthly" },
  { id: "hr.headcount", label: "تعداد کارکنان", domain: "hr", unit: "count", aggregation: "latest", allowedDimensions: ["month"], official: true, description: "تعداد نیروی فعال در آخرین دوره", formula: "headcount در آخرین سال/ماه", source: "hr.db / headcount_by_month" },
  { id: "inventory.sellable_qty", label: "موجودی قابل فروش", domain: "inventory", unit: "count", aggregation: "sum", allowedDimensions: ["warehouse", "item"], official: true, description: "موجودی پس از کسر رزرو", formula: "SUM(sellable_qty)", source: "inventory.db / inventory_lines" },
  { id: "inventory.reserved_qty", label: "موجودی رزروشده", domain: "inventory", unit: "count", aggregation: "sum", allowedDimensions: ["warehouse", "item"], official: true, description: "جمع تعداد رزروشده", formula: "SUM(reserved_qty)", source: "inventory.db / inventory_lines" },
];

export const METRIC_CATALOG: readonly MetricDefinition[] = Object.freeze(
  METRICS.map((metric) => Object.freeze({ ...metric, allowedDimensions: Object.freeze([...metric.allowedDimensions]) }))
);

export function getMetricDefinition(id: string): MetricDefinition | null {
  return METRIC_CATALOG.find((metric) => metric.id === id) ?? null;
}
