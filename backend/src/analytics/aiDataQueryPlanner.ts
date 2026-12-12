import type Database from "better-sqlite3";
import type { AiProvider } from "../ai/provider";
import type { AppRole } from "../security/authorization";
import type { AnalyticsPresentation, AnalyticsWidget } from "./presentation";
import type { SemanticCalculationResult, SemanticUnit } from "./semanticMeasureAgent";
import { formatSemanticValue } from "./semanticMeasureAgent";
import { isOverallPnlQuestion, PNL_SUMMARY_METRICS, summaryMetricId } from "./pnlSummaryMetrics";

type DatasetId = "sales" | "club" | "receivables" | "pnl" | "pnlSummary";
type Order = "asc" | "desc";
type FilterOperator = "eq" | "contains";
interface QueryFilter { field: string; operator: FilterOperator; value: string }
interface QueryPlan {
  kind: "query"; dataset: DatasetId; title: string; dimension: string | null; metric: string;
  filters: QueryFilter[]; year: number | null; month: number | null;
  relativePeriod: "latest" | "previous" | null; order: Order; limit: number;
}

interface MetricDefinition { id: string; expression: string; unit: SemanticUnit; label: string; formula: string }
interface DatasetDefinition {
  table: string;
  topic: AnalyticsPresentation["topic"];
  dimensions: Record<string, string>;
  filters: Record<string, string>;
  metrics: Record<string, MetricDefinition>;
}

const DATASETS: Record<DatasetId, DatasetDefinition> = {
  pnlSummary: {
    table: "pnl_summary", topic: "pnl", dimensions: { period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" }, filters: {},
    metrics: Object.fromEntries(PNL_SUMMARY_METRICS.map(metric => [metric.id, metric])),
  },
  sales: {
    table: "sales_lines", topic: "sales",
    dimensions: { employee: "employee", center: "center", customer: "customer_name", product: "product_name", group: "product_group", period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" },
    filters: { employee: "employee", center: "center", customer: "customer_name", product: "product_name", group: "product_group", invoiceType: "invoice_type" },
    metrics: {
      "sales.net_amount": { id: "sales.net_amount", expression: "SUM(net_amount)", unit: "rial", label: "فروش ریالی", formula: "SUM(net_amount)" },
      "sales.quantity": { id: "sales.quantity", expression: "SUM(qty)", unit: "count", label: "فروش تعدادی", formula: "SUM(qty)" },
      "sales.invoice_count": { id: "sales.invoice_count", expression: "COUNT(DISTINCT invoice_key)", unit: "count", label: "تعداد فاکتور", formula: "COUNT(DISTINCT invoice_key)" },
      "sales.aov": { id: "sales.aov", expression: "SUM(net_amount)*1.0/NULLIF(COUNT(DISTINCT invoice_key),0)", unit: "rial", label: "میانگین ارزش فاکتور", formula: "SUM(net_amount) ÷ COUNT(DISTINCT invoice_key)" },
    },
  },
  club: {
    table: "club_lines", topic: "sales",
    dimensions: { cashier: "cashier", center: "center", customer: "customer_name", product: "product_name", period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" },
    filters: { cashier: "cashier", center: "center", customer: "customer_name", product: "product_name" },
    metrics: {
      "club.net_sales": { id: "club.net_sales", expression: "SUM(net_sales)", unit: "rial", label: "فروش باشگاه", formula: "SUM(net_sales)" },
      "club.customers": { id: "club.customers", expression: "COUNT(DISTINCT customer_code)", unit: "count", label: "تعداد مشتری باشگاه", formula: "COUNT(DISTINCT customer_code)" },
      "club.invoices": { id: "club.invoices", expression: "COUNT(DISTINCT invoice_key)", unit: "count", label: "تعداد خرید باشگاه", formula: "COUNT(DISTINCT invoice_key)" },
      "club.points": { id: "club.points", expression: "SUM(points_earned)", unit: "count", label: "امتیاز دریافتی", formula: "SUM(points_earned)" },
      "club.credit_used": { id: "club.credit_used", expression: "SUM(credit_used)", unit: "rial", label: "اعتبار مصرف‌شده", formula: "SUM(credit_used)" },
    },
  },
  receivables: {
    table: "receivables", topic: "receivables",
    dimensions: { employee: "visitor", customer: "customer_name", group: "customer_group", settlement: "settlement_method", period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" },
    filters: { employee: "visitor", customer: "customer_name", group: "customer_group", settlement: "settlement_method", invoiceKind: "invoice_kind" },
    metrics: {
      "receivables.unpaid": { id: "receivables.unpaid", expression: "SUM(amount_unpaid)", unit: "rial", label: "مانده مطالبات", formula: "SUM(amount_unpaid)" },
      "receivables.paid": { id: "receivables.paid", expression: "SUM(amount_paid)", unit: "rial", label: "مبلغ وصول‌شده", formula: "SUM(amount_paid)" },
      "receivables.collection_rate": { id: "receivables.collection_rate", expression: "SUM(amount_paid)*100.0/NULLIF(SUM(invoice_net_amount),0)", unit: "percent", label: "نرخ وصول", formula: "SUM(amount_paid) ÷ SUM(invoice_net_amount) × 100" },
      "receivables.dso": { id: "receivables.dso", expression: "SUM(debt_age_days*amount_unpaid)*1.0/NULLIF(SUM(amount_unpaid),0)", unit: "count", label: "DSO وزنی", formula: "SUM(debt_age_days × amount_unpaid) ÷ SUM(amount_unpaid)" },
    },
  },
  pnl: {
    table: "pnl_detail", topic: "pnl",
    dimensions: { employee: "person", center: "center", customer: "customer_name", product: "product_name", period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" },
    filters: { employee: "person", center: "center", customer: "customer_name", product: "product_name" },
    metrics: {
      "profit.net_sales": { id: "profit.net_sales", expression: "SUM(net_sales)", unit: "rial", label: "فروش خالص", formula: "SUM(net_sales)" },
      "profit.gross_profit": { id: "profit.gross_profit", expression: "SUM(gross_profit)", unit: "rial", label: "سود ناخالص", formula: "SUM(gross_profit)" },
      "profit.net_profit": { id: "profit.net_profit", expression: "SUM(net_profit)", unit: "rial", label: "سود ویژه", formula: "SUM(net_profit)" },
      "profit.net_margin": { id: "profit.net_margin", expression: "SUM(net_profit)*100.0/NULLIF(SUM(net_sales),0)", unit: "percent", label: "حاشیه سود ویژه", formula: "SUM(net_profit) ÷ SUM(net_sales) × 100" },
    },
  },
};

function parseObject(content: string): Record<string, unknown> | null {
  const start = content.indexOf("{"); const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>; } catch { return null; }
}

function validatePlan(raw: Record<string, unknown> | null, role: AppRole): QueryPlan | null {
  if (!raw || raw.kind !== "query" || typeof raw.dataset !== "string" || !(raw.dataset in DATASETS)) return null;
  const dataset = raw.dataset as DatasetId;
  if ((dataset === "pnl" || dataset === "pnlSummary") && role !== "owner") return null;
  const definition = DATASETS[dataset];
  if (typeof raw.metric !== "string" || !definition.metrics[raw.metric]) return null;
  const dimension = raw.dimension === null || raw.dimension === undefined ? null : String(raw.dimension);
  if (dimension && !definition.dimensions[dimension]) return null;
  const rawFilters = Array.isArray(raw.filters) ? raw.filters : [];
  const filters = rawFilters.flatMap((value): QueryFilter[] => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    if (typeof item.field !== "string" || !definition.filters[item.field]) return [];
    if (item.operator !== "eq" && item.operator !== "contains") return [];
    if (typeof item.value !== "string" || !item.value.trim() || item.value.length > 120) return [];
    return [{ field: item.field, operator: item.operator, value: item.value.trim() }];
  });
  if (filters.length !== rawFilters.length) return null;
  const year = raw.year === null || raw.year === undefined ? null : Number(raw.year);
  const month = raw.month === null || raw.month === undefined ? null : Number(raw.month);
  if (year !== null && (!Number.isInteger(year) || year < 1300 || year > 1500)) return null;
  if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) return null;
  if (raw.relativePeriod != null && raw.relativePeriod !== "latest" && raw.relativePeriod !== "previous") return null;
  if (raw.relativePeriod && (year !== null || month !== null)) return null;
  return {
    kind: "query", dataset,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 100) : definition.metrics[String(raw.metric)].label,
    dimension, metric: String(raw.metric), filters, year, month,
    relativePeriod: raw.relativePeriod === "latest" || raw.relativePeriod === "previous" ? raw.relativePeriod : null,
    order: raw.order === "asc" ? "asc" : "desc",
    limit: Math.max(1, Math.min(Number.isInteger(Number(raw.limit)) ? Number(raw.limit) : 20, 50)),
  };
}

function prompt(message: string, role: AppRole): string {
  const catalog = Object.fromEntries(Object.entries(DATASETS)
    .filter(([id]) => role === "owner" || !id.startsWith("pnl"))
    .map(([id, value]) => [id, {
      dimensions: Object.keys(value.dimensions), filterFields: Object.keys(value.filters),
      metrics: Object.values(value.metrics).map((metric) => ({ id: metric.id, label: metric.label })),
    }]));
  return [
    "You are a Persian BI query planner. Return one JSON object only; never return SQL, prose, or data values.",
    "Use only the supplied catalog. Map the user's full request, including conversation context, to one safe aggregate query.",
    "Schema: {kind:'query',dataset,title,dimension,metric,filters:[{field,operator:'eq'|'contains',value}],year,month,relativePeriod:'latest'|'previous'|null,order:'asc'|'desc',limit}.",
    "For «این ماه/آخرین ماه» use relativePeriod=latest. For «ماه قبل/ماه گذشته» use relativePeriod=previous. Relative periods are resolved from the newest available dataset period, never the system date.",
    "Use dimension=null for a total. Use period for a trend. Return {kind:'unsupported'} when one query cannot answer accurately.",
    "Overall company P&L uses pnlSummary and pnl.* metrics; marketer/product/customer/branch profit uses pnl and profit.*. Never substitute detail profit for overall financial statements.",
    "Catalog:", JSON.stringify(catalog), "User request:", message,
  ].join("\n");
}

// Structural validity alone cannot prove that a model plan answers the request.
// These deterministic checks protect explicit constraints; the model can still
// interpret free-form language, but cannot silently drop a clear period/metric.
function coverageIssues(message: string, plan: QueryPlan): string[] {
  const text = message.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ");
  const issues: string[] = [];
  const year = text.match(/\b(1[34]\d{2})\b/)?.[1];
  const monthNames = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const months = monthNames.flatMap((name, index) => new RegExp(`(?:^|[\\s،])${name}(?=$|[\\s،؟?])`).test(text) ? [index + 1] : []);
  const date = text.match(/\b(1[34]\d{2})\/(\d{1,2})(?!\/\d)/);
  if (year && (plan.year !== Number(year) || plan.relativePeriod)) issues.push("explicit-year-not-preserved");
  const month = date ? Number(date[2]) : months[0];
  if (months.length > 1) issues.push("multiple-periods-require-composite-analysis");
  if (month && (plan.month !== month || plan.relativePeriod)) issues.push("explicit-month-not-preserved");
  if (!month && /ماه (?:قبل|گذشته|پیش)/.test(text) && plan.relativePeriod !== "previous") issues.push("previous-period-not-preserved");
  if (!month && /این ماه|ماه جاری|آخرین ماه/.test(text) && plan.relativePeriod !== "latest") issues.push("latest-period-not-preserved");
  if (plan.dataset === "sales") {
    if (/فروش تعدادی|مقدار فروش|تعداد واحد/.test(text) && plan.metric !== "sales.quantity") issues.push("requested-quantity-not-preserved");
    if (/فروش ریالی|خالص فروش/.test(text) && plan.metric !== "sales.net_amount") issues.push("requested-net-amount-not-preserved");
    for (const [pattern, value] of [[/ایکامرس|ای ?کامرس|e-?commerce/i, "e-commerce"], [/هورکا/, "هورکا"]] as const) {
      if (pattern.test(text) && !plan.filters.some(f => f.field === "center" && f.value === value)) issues.push(`requested-center-not-preserved:${value}`);
    }
  }
  if (/به تفکیک|هر |برتر|کمترین|بیشترین|رتبه/.test(text)) {
    const required = /ویزیتور|بازاریاب|کارمند/.test(text) ? "employee" : /فروشگاه|شعبه|مرکز/.test(text) ? "center" : /محصول|کالا/.test(text) ? "product" : /مشتری/.test(text) ? "customer" : null;
    if (required && plan.dimension !== required) issues.push(`requested-dimension-not-preserved:${required}`);
  }
  return issues;
}

function execute(plan: QueryPlan, db: Database.Database): SemanticCalculationResult | null {
  const dataset = DATASETS[plan.dataset]; const metric = dataset.metrics[plan.metric];
  const where: string[] = []; const params: Record<string, string | number> = {};
  let effectiveYear = plan.year; let effectiveMonth = plan.month;
  if (plan.relativePeriod) {
    const latest = db.prepare(`SELECT year_jalali AS year, month_num AS month FROM ${dataset.table}
      WHERE year_jalali IS NOT NULL AND month_num IS NOT NULL
      ORDER BY year_jalali DESC, month_num DESC LIMIT 1`).get() as { year: number; month: number } | undefined;
    if (!latest) return null;
    if (plan.relativePeriod === "latest") {
      effectiveYear = latest.year; effectiveMonth = latest.month;
    } else {
      effectiveYear = latest.month === 1 ? latest.year - 1 : latest.year;
      effectiveMonth = latest.month === 1 ? 12 : latest.month - 1;
    }
  }
  if (effectiveYear !== null) { where.push("year_jalali = @year"); params.year = effectiveYear; }
  if (effectiveMonth !== null) { where.push("month_num = @month"); params.month = effectiveMonth; }
  plan.filters.forEach((filter, index) => {
    const column = dataset.filters[filter.field]; const key = `f${index}`;
    where.push(filter.operator === "eq" ? `${column} = @${key}` : `${column} LIKE @${key}`);
    params[key] = filter.operator === "eq" ? filter.value : `%${filter.value}%`;
  });
  const dimensionExpression = plan.dimension ? dataset.dimensions[plan.dimension] : null;
  // Club balances are customer snapshots repeated on item rows, not flows.
  // Filter first, then keep one latest observation per customer and dimension.
  const customerSnapshot = plan.dataset === "club" && ["club.points", "club.credit_used"].includes(plan.metric);
  const source = customerSnapshot
    ? `(SELECT * FROM (SELECT *,ROW_NUMBER() OVER(PARTITION BY customer_code${dimensionExpression ? `,${dimensionExpression}` : ""} ORDER BY invoice_date_jalali DESC,rowid DESC) AS snapshot_rank FROM ${dataset.table} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}) WHERE snapshot_rank=1)`
    : dataset.table;
  const sql = `SELECT ${dimensionExpression ? `${dimensionExpression} AS label,` : "'کل' AS label,"}
    ${metric.expression} AS value FROM ${source}
    ${!customerSnapshot && where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ${dimensionExpression ? `GROUP BY ${dimensionExpression}` : ""}
    HAVING value IS NOT NULL
    ORDER BY ${plan.dimension === "period" ? "label DESC" : `value ${plan.order.toUpperCase()}`} LIMIT ${plan.limit}`;
  const rows = db.prepare(sql).all(params) as Array<{ label: string; value: number }>;
  if (plan.dimension === "period") rows.reverse();
  const recordCount = (db.prepare(`SELECT COUNT(*) AS n FROM ${dataset.table} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`).get(params) as { n: number }).n;
  const undefinedResult = recordCount > 0 && !rows.length;
  const empty = recordCount === 0;
  const summary = empty ? "در منبع موجود، برای دوره و فیلترهای اجراشده هیچ رکوردی ثبت نشده است؛ این به معنی نبود کل دیتای گزارش نیست."
    : undefinedResult ? "رکورد در این دامنه وجود دارد، اما نسبت به دلیل مخرج صفر یا مقادیر تهی تعریف نشده است."
      : rows.slice(0, 10).map((row, index) => `${index + 1}) ${row.label}: ${formatSemanticValue(Number(row.value), metric.unit)}`).join("؛ ");
  const widgets: AnalyticsWidget[] = [
    ...(!empty && !undefinedResult ? [{ type: "kpi" as const, metricId: metric.id, title: plan.dimension ? `برترین: ${rows[0].label}` : metric.label, value: Number(rows[0].value), unit: metric.unit }] : [{ type: "insight" as const, title: empty ? "دامنه بدون رکورد" : "مقدار تعریف‌نشده", text: summary, tone: "neutral" as const }]),
    { type: "table", title: plan.title, columns: [{ key: "label", label: plan.dimension ? plan.dimension : "مجموع", unit: "text" }, { key: "value", label: metric.label, unit: metric.unit }], rows },
  ];
  if (plan.dimension) widgets.splice(1, 0, {
    type: "chart", chartType: plan.dimension === "period" ? "line" : "bar", title: plan.title,
    labels: rows.map((row) => String(row.label)), series: [{ metricId: metric.id, name: metric.label, values: rows.map((row) => Number(row.value)), unit: metric.unit }],
  });
  const generatedAt = new Date().toISOString();
  return {
    reply: summary, measures: [metric.id], dimension: plan.dimension as SemanticCalculationResult["dimension"],
    presentation: {
      id: `data-query-${Date.now()}`, topic: dataset.topic, title: plan.title, summary, generatedAt,
      executionRecipe: { kind: "query", question: plan.title, plan: { ...plan } },
      appliedContext: { period: effectiveYear === null ? effectiveMonth === null ? "کل تاریخچه" : `ماه ${effectiveMonth} / همه سال‌ها` : `${effectiveYear}/${effectiveMonth ?? "همه ماه‌ها"}`, filters: plan.filters.map((filter) => `${filter.field}: ${filter.value}`) },
      sourceLabel: "AI Data Planner + موتور Query امن TeaShop", widgets,
      explainability: { method: "deterministic-metrics", evidence: [{
        metricId: metric.id, label: metric.label, definition: "پرس‌وجوی تجمیعی روی داده منتشرشده و فیلترهای allowlist.",
        formula: customerSnapshot ? `${metric.formula} over latest customer snapshot after filters (invoice_date_jalali DESC, rowid DESC)` : metric.formula, source: `management.db / ${dataset.table}`, asOf: generatedAt,
      }], caveats: ["مدل فقط برنامه ساختاریافته ساخته است؛ SQL و اعداد توسط مدل تولید یا اجرا نشده‌اند.", "فیلترها، بُعدها و Measureها فقط از فهرست مجاز پذیرفته می‌شوند."] },
    },
  };
}

export async function planAndExecuteDataQuestion(message: string, db: Database.Database, provider: AiProvider, role: AppRole): Promise<SemanticCalculationResult | null> {
  const messages: import("../ai/provider").AiMessage[] = [
    { role: "system", content: "Return valid JSON only. Never output SQL or calculate values." },
    { role: "user", content: prompt(message, role) },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const content = await provider.complete({ messages, temperature: 0, maxTokens: 1200, responseFormat: "json_object" });
    const raw = parseObject(content);
    if (raw?.kind === "unsupported") return null;
    // Enforce source meaning independently of the LLM's dataset selection.
    if (raw && isOverallPnlQuestion(message)) {
      raw.dataset = "pnlSummary";
      raw.metric = summaryMetricId(String(raw.metric));
      if (!raw.relativePeriod && raw.year == null && raw.month == null && raw.dimension == null) raw.relativePeriod = "latest";
    }
    const plan = validatePlan(raw, role);
    // A forbidden dataset must not be offered to a restricted user in a repair.
    if (String(raw?.dataset).startsWith("pnl") && role !== "owner") return null;
    const issues = plan ? coverageIssues(message, plan) : ["invalid-allowlist-schema"];
    if (plan && !issues.length) {
      const result = execute(plan, db);
      if (result?.presentation.executionRecipe) result.presentation.executionRecipe.question = message;
      return result;
    }
    messages.push({ role: "assistant", content }, { role: "user", content: `Plan rejected: ${issues.join(", ")}. Preserve the full original request and correct the plan. If this schema cannot represent every requested output return {"kind":"unsupported"}.` });
  }
  return null;
}

export function executeStoredQueryPlan(raw: Record<string, unknown>, db: Database.Database, role: AppRole): SemanticCalculationResult | null {
  const plan = validatePlan(raw, role);
  return plan ? execute(plan, db) : null;
}
