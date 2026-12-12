import type Database from "better-sqlite3";
import type { AiProvider } from "../ai/provider";
import type { AppRole } from "../security/authorization";
import type { AnalyticsPresentation, AnalyticsWidget, ChartWidget, TableWidget } from "./presentation";
import { classifySalesPerson } from "./tshopManagement";
import { formatSemanticValue, type SemanticDimensionId, type SemanticPersonRole, type SemanticUnit, type SemanticCalculationResult } from "./semanticMeasureAgent";
import { isOverallPnlQuestion, PNL_SUMMARY_METRICS, summaryMetricId } from "./pnlSummaryMetrics";

type PeriodScope = "all" | "latest" | "previous" | "recent3";
type Direction = "high" | "low";
type CompareOperator = "gt" | "gte" | "lt" | "lte" | "eq";
type Expression = { ref: string } | { value: number } | {
  op: "add" | "subtract" | "multiply" | "divide" | "ratio" | "percent_change";
  left: Expression;
  right: Expression;
} | { aggregate: "sum" | "average"; ref: string };

interface MetricRequest { key: string; metric: string; period: PeriodScope; year?: number; month?: number }
interface ScopedFilter { field: SemanticDimensionId; value: string }
interface DerivedRequest { key: string; label: string; expression: Expression; unit: SemanticUnit }
interface ConditionRequest {
  left: string;
  op: CompareOperator;
  right: { value: number } | { ref: string } | { aggregate: "average"; ref: string };
}
interface ScoreRequest {
  key: string;
  label: string;
  components: Array<{ ref: string; weight: number; direction: Direction }>;
}
interface ScenarioRequest {
  source: string;
  targetRank: number;
  changePct: number;
  outputKey: string;
  label: string;
}
interface CorrelationRequest {
  left: string;
  right: string;
  label: string;
}
interface CompositePlan {
  kind: "composite";
  title: string;
  dimension: SemanticDimensionId;
  role: SemanticPersonRole | null;
  metrics: MetricRequest[];
  derived: DerivedRequest[];
  conditions: ConditionRequest[];
  score: ScoreRequest | null;
  scenario: ScenarioRequest | null;
  correlation: CorrelationRequest | null;
  labelContains: string | null;
  orderBy: string;
  order: "asc" | "desc";
  limit: number;
  filters?: ScopedFilter[];
}

interface MetricDefinition {
  id: string;
  label: string;
  source: "sales_lines" | "pnl_detail" | "pnl_summary" | "receivables" | "targets";
  expression: string;
  unit: SemanticUnit;
  formula: string;
  dimensions: Partial<Record<SemanticDimensionId, string>>;
}

const SALES_DIMENSIONS: MetricDefinition["dimensions"] = {
  period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)", center: "center", employee: "employee",
  product: "product_name", customer: "customer_name", group: "product_group",
};
const PNL_DIMENSIONS: MetricDefinition["dimensions"] = {
  period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)", center: "center", employee: "person",
  product: "product_name", customer: "customer_name",
  group: "COALESCE((SELECT MAX(s.product_group) FROM sales_lines s WHERE s.product_code=pnl_detail.product_code),'نامشخص')",
};
const RECEIVABLE_DIMENSIONS: MetricDefinition["dimensions"] = {
  period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)", employee: "visitor",
  customer: "customer_name", group: "customer_group",
};
const TARGET_DIMENSIONS: MetricDefinition["dimensions"] = {
  period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)", employee: "entity", center: "entity", group: "product_group",
};

const METRICS: MetricDefinition[] = [
  ...PNL_SUMMARY_METRICS.map(metric => ({ ...metric, source: "pnl_summary" as const, dimensions: { period: "CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num)" } })),
  { id: "sales.net_amount", label: "فروش ریالی", source: "sales_lines", expression: "SUM(net_amount)", unit: "rial", formula: "SUM(net_amount)", dimensions: SALES_DIMENSIONS },
  { id: "sales.quantity", label: "فروش تعدادی", source: "sales_lines", expression: "SUM(qty)", unit: "count", formula: "SUM(qty)", dimensions: SALES_DIMENSIONS },
  { id: "sales.invoice_count", label: "تعداد فاکتور", source: "sales_lines", expression: "COUNT(DISTINCT invoice_key)", unit: "count", formula: "COUNT(DISTINCT invoice_key)", dimensions: SALES_DIMENSIONS },
  { id: "sales.unique_customers", label: "مشتری یکتا", source: "sales_lines", expression: "COUNT(DISTINCT customer_code)", unit: "count", formula: "COUNT(DISTINCT customer_code)", dimensions: SALES_DIMENSIONS },
  { id: "sales.aov", label: "میانگین ارزش فاکتور", source: "sales_lines", expression: "SUM(net_amount)*1.0/NULLIF(COUNT(DISTINCT invoice_key),0)", unit: "rial", formula: "SUM(net_amount) ÷ COUNT(DISTINCT invoice_key)", dimensions: SALES_DIMENSIONS },
  { id: "sales.avg_unit_price", label: "میانگین قیمت واحد", source: "sales_lines", expression: "SUM(net_amount)*1.0/NULLIF(SUM(qty),0)", unit: "rial", formula: "SUM(net_amount) ÷ SUM(qty)", dimensions: SALES_DIMENSIONS },
  { id: "sales.repeat_rate", label: "نرخ تکرار خرید", source: "sales_lines", expression: "", unit: "percent", formula: "customers_with_2plus_invoices ÷ unique_customers × 100", dimensions: SALES_DIMENSIONS },
  { id: "sales.top5_dependency", label: "وابستگی به پنج مشتری برتر", source: "sales_lines", expression: "", unit: "percent", formula: "sales_of_top_5_customers ÷ total_sales × 100", dimensions: SALES_DIMENSIONS },
  { id: "profit.net_sales", label: "فروش خالص", source: "pnl_detail", expression: "SUM(net_sales)", unit: "rial", formula: "SUM(net_sales)", dimensions: PNL_DIMENSIONS },
  { id: "profit.gross_profit", label: "سود ناخالص", source: "pnl_detail", expression: "SUM(gross_profit)", unit: "rial", formula: "SUM(gross_profit)", dimensions: PNL_DIMENSIONS },
  { id: "profit.net_profit", label: "سود ویژه", source: "pnl_detail", expression: "SUM(net_profit)", unit: "rial", formula: "SUM(net_profit)", dimensions: PNL_DIMENSIONS },
  { id: "profit.gross_margin", label: "حاشیه سود ناخالص", source: "pnl_detail", expression: "SUM(gross_profit)*100.0/NULLIF(SUM(net_sales),0)", unit: "percent", formula: "SUM(gross_profit) ÷ SUM(net_sales) × 100", dimensions: PNL_DIMENSIONS },
  { id: "profit.net_margin", label: "حاشیه سود ویژه", source: "pnl_detail", expression: "SUM(net_profit)*100.0/NULLIF(SUM(net_sales),0)", unit: "percent", formula: "SUM(net_profit) ÷ SUM(net_sales) × 100", dimensions: PNL_DIMENSIONS },
  { id: "receivables.unpaid", label: "مانده مطالبات", source: "receivables", expression: "SUM(amount_unpaid)", unit: "rial", formula: "SUM(amount_unpaid)", dimensions: RECEIVABLE_DIMENSIONS },
  { id: "receivables.paid", label: "مبلغ وصول‌شده", source: "receivables", expression: "SUM(amount_paid)", unit: "rial", formula: "SUM(amount_paid)", dimensions: RECEIVABLE_DIMENSIONS },
  { id: "receivables.collection_rate", label: "نرخ وصول", source: "receivables", expression: "SUM(amount_paid)*100.0/NULLIF(SUM(invoice_net_amount),0)", unit: "percent", formula: "SUM(amount_paid) ÷ SUM(invoice_net_amount) × 100", dimensions: RECEIVABLE_DIMENSIONS },
  { id: "receivables.dso", label: "DSO وزنی", source: "receivables", expression: "SUM(debt_age_days*amount_unpaid)*1.0/NULLIF(SUM(amount_unpaid),0)", unit: "count", formula: "SUM(debt_age_days × amount_unpaid) ÷ SUM(amount_unpaid)", dimensions: RECEIVABLE_DIMENSIONS },
  { id: "targets.target_qty", label: "تارگت تعدادی", source: "targets", expression: "SUM(target_qty)", unit: "count", formula: "SUM(target_qty)", dimensions: TARGET_DIMENSIONS },
  { id: "targets.achievement", label: "درصد تحقق تارگت", source: "targets", expression: "", unit: "percent", formula: "sales.quantity ÷ targets.target_qty × 100", dimensions: TARGET_DIMENSIONS },
];
const METRIC_BY_ID = new Map(METRICS.map((metric) => [metric.id, metric]));
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const PROFIT_PATTERN = /^(?:profit|pnl)\./;

function normalizeText(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim().toLowerCase();
}

export function shouldUseCompositePlanner(message: string): boolean {
  const text = normalizeText(message);
  const dataTerms = text.match(/فروش|سود|حاشیه|مطالبات|وصول|dso|تارگت|هدف|مشتری|فاکتور|ویزیتور|بازاریاب|صندوق|محصول|کالا|مرکز/g)?.length ?? 0;
  return dataTerms >= 2 || /(امتیاز(?:.*وزن|.*ترکیب)|نرمال|سناریو|اگر.*درصد|(?:با )?فرض.*تورم|تورم.*(?:فروش|رشد واقعی)|رشد واقعی.*فروش|رشد.*کاهش|میانگین|رتبه.*ترکیب|همبستگی|وابستگی|سه ماه|ماه قبل)/i.test(text);
}

function parseObject(content: string): Record<string, unknown> | null {
  const start = content.indexOf("{"); const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>; } catch { return null; }
}

function validateExpression(raw: unknown, keys: Set<string>, depth = 0): Expression | null {
  if (!raw || typeof raw !== "object" || depth > 8) return null;
  const node = raw as Record<string, unknown>;
  if ((node.aggregate === "sum" || node.aggregate === "average") && typeof node.ref === "string" && keys.has(node.ref)) return { aggregate: node.aggregate, ref: node.ref };
  if (typeof node.ref === "string" && keys.has(node.ref)) return { ref: node.ref };
  if (Number.isFinite(Number(node.value)) && Object.keys(node).length === 1) return { value: Number(node.value) };
  const operations = new Set(["add", "subtract", "multiply", "divide", "ratio", "percent_change"]);
  if (typeof node.op !== "string" || !operations.has(node.op)) return null;
  const left = validateExpression(node.left, keys, depth + 1); const right = validateExpression(node.right, keys, depth + 1);
  return left && right ? { op: node.op as Expression extends { op: infer T } ? T : never, left, right } : null;
}

function validatePlan(raw: Record<string, unknown> | null, role: AppRole): CompositePlan | null {
  if (!raw || raw.kind !== "composite" || typeof raw.dimension !== "string") return null;
  const validDimensions = new Set<SemanticDimensionId>(["employee", "center", "product", "customer", "group", "period"]);
  if (!validDimensions.has(raw.dimension as SemanticDimensionId)) return null;
  const roleFilter = raw.role === null || raw.role === undefined ? null : raw.role;
  if (roleFilter !== null && roleFilter !== "visitor" && roleFilter !== "cashier" && roleFilter !== "channel") return null;
  if (!Array.isArray(raw.metrics) || raw.metrics.length < 1 || raw.metrics.length > 12) return null;
  const keys = new Set<string>();
  const metrics: MetricRequest[] = [];
  for (const item of raw.metrics) {
    if (!item || typeof item !== "object") return null;
    const value = item as Record<string, unknown>;
    if (typeof value.key !== "string" || !KEY_PATTERN.test(value.key) || keys.has(value.key)) return null;
    if (typeof value.metric !== "string" || !METRIC_BY_ID.has(value.metric)) return null;
    if (role !== "owner" && PROFIT_PATTERN.test(value.metric)) return null;
    const period = value.period ?? "all";
    if (period !== "all" && period !== "latest" && period !== "previous" && period !== "recent3") return null;
    const year = value.year == null ? undefined : Number(value.year);
    const month = value.month == null ? undefined : Number(value.month);
    if (year !== undefined && (!Number.isInteger(year) || year < 1300 || year > 1500)) return null;
    if (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12)) return null;
    if ((year !== undefined || month !== undefined) && period !== "all") return null;
    keys.add(value.key); metrics.push({ key: value.key, metric: value.metric, period, ...(year === undefined ? {} : { year }), ...(month === undefined ? {} : { month }) });
  }
  const filters: ScopedFilter[] = [];
  if (raw.filters !== undefined && !Array.isArray(raw.filters)) return null;
  for (const rawFilter of Array.isArray(raw.filters) ? raw.filters : []) {
    if (!rawFilter || typeof rawFilter !== "object") return null;
    const filter = rawFilter as Record<string, unknown>;
    if (typeof filter.field !== "string" || filter.field === "period" || typeof filter.value !== "string" || !filter.value.trim() || filter.value.length > 120) return null;
    const field = filter.field as SemanticDimensionId;
    if (!metrics.every(item => Boolean(METRIC_BY_ID.get(item.metric)!.dimensions[field]))) return null;
    filters.push({ field, value: filter.value.trim() });
  }
  const derived: DerivedRequest[] = [];
  for (const item of Array.isArray(raw.derived) ? raw.derived : []) {
    if (!item || typeof item !== "object") return null;
    const value = item as Record<string, unknown>;
    if (typeof value.key !== "string" || !KEY_PATTERN.test(value.key) || keys.has(value.key)) return null;
    const expression = validateExpression(value.expression, keys);
    if (!expression || (value.unit !== "rial" && value.unit !== "count" && value.unit !== "percent")) return null;
    const label = typeof value.label === "string" && value.label.trim() ? value.label.trim().slice(0, 80) : value.key;
    keys.add(value.key); derived.push({ key: value.key, label, expression, unit: value.unit });
  }
  let score: ScoreRequest | null = null;
  if (raw.score && typeof raw.score === "object") {
    const value = raw.score as Record<string, unknown>;
    if (typeof value.key !== "string" || !KEY_PATTERN.test(value.key) || keys.has(value.key) || !Array.isArray(value.components)) return null;
    const components = value.components.flatMap((item): ScoreRequest["components"] => {
      if (!item || typeof item !== "object") return [];
      const part = item as Record<string, unknown>; const weight = Number(part.weight);
      if (typeof part.ref !== "string" || !keys.has(part.ref) || !Number.isFinite(weight) || weight <= 0 || (part.direction !== "high" && part.direction !== "low")) return [];
      return [{ ref: part.ref, weight, direction: part.direction }];
    });
    if (components.length !== value.components.length || !components.length) return null;
    const total = components.reduce((sum, item) => sum + item.weight, 0);
    score = { key: value.key, label: typeof value.label === "string" ? value.label.slice(0, 80) : "امتیاز ترکیبی", components: components.map((item) => ({ ...item, weight: item.weight / total })) };
    keys.add(score.key);
  }
  let scenario: ScenarioRequest | null = null;
  if (raw.scenario && typeof raw.scenario === "object") {
    const value = raw.scenario as Record<string, unknown>;
    const changePct = Number(value.changePct); const targetRank = Number(value.targetRank);
    if (typeof value.source !== "string" || !keys.has(value.source) || typeof value.outputKey !== "string" || !KEY_PATTERN.test(value.outputKey) || keys.has(value.outputKey)) return null;
    if (!Number.isFinite(changePct) || changePct < -100 || changePct > 1000 || !Number.isInteger(targetRank) || targetRank < 1 || targetRank > 50) return null;
    scenario = { source: value.source, targetRank, changePct, outputKey: value.outputKey, label: typeof value.label === "string" ? value.label.slice(0, 80) : "مقدار سناریو" };
    keys.add(scenario.outputKey);
  }
  const conditions: ConditionRequest[] = [];
  for (const item of Array.isArray(raw.conditions) ? raw.conditions : []) {
    if (!item || typeof item !== "object") return null;
    const value = item as Record<string, unknown>;
    if (typeof value.left !== "string" || !keys.has(value.left) || !["gt", "gte", "lt", "lte", "eq"].includes(String(value.op)) || !value.right || typeof value.right !== "object") return null;
    const rightRaw = value.right as Record<string, unknown>; let right: ConditionRequest["right"] | null = null;
    if (Number.isFinite(Number(rightRaw.value))) right = { value: Number(rightRaw.value) };
    else if (typeof rightRaw.ref === "string" && keys.has(rightRaw.ref) && rightRaw.aggregate === "average") right = { aggregate: "average", ref: rightRaw.ref };
    else if (typeof rightRaw.ref === "string" && keys.has(rightRaw.ref)) right = { ref: rightRaw.ref };
    if (!right) return null;
    conditions.push({ left: value.left, op: value.op as CompareOperator, right });
  }
  let correlation: CorrelationRequest | null = null;
  if (raw.correlation && typeof raw.correlation === "object") {
    const value = raw.correlation as Record<string, unknown>;
    if (typeof value.left !== "string" || !keys.has(value.left) || typeof value.right !== "string" || !keys.has(value.right) || value.left === value.right) return null;
    correlation = {
      left: value.left,
      right: value.right,
      label: typeof value.label === "string" && value.label.trim() ? value.label.trim().slice(0, 100) : "ضریب همبستگی پیرسون",
    };
  }
  const orderBy = typeof raw.orderBy === "string" && keys.has(raw.orderBy) ? raw.orderBy : scenario?.outputKey ?? score?.key ?? metrics[0].key;
  return {
    kind: "composite", title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 100) : "تحلیل ترکیبی",
    dimension: raw.dimension as SemanticDimensionId, role: roleFilter as SemanticPersonRole | null,
    metrics, derived, conditions, score, scenario, correlation, filters, orderBy, order: raw.order === "asc" ? "asc" : "desc",
    labelContains: typeof raw.labelContains === "string" && raw.labelContains.trim() ? normalizedLabel(raw.labelContains).slice(0, 80) : null,
    limit: Math.max(1, Math.min(Number.isInteger(Number(raw.limit)) ? Number(raw.limit) : 20, 50)),
  };
}

function normalizedLabel(value: unknown): string {
  return String(value ?? "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();
}

function periodClause(db: Database.Database, table: string, scope: PeriodScope, clauses: string[], params: Record<string, string | number>) {
  if (scope === "all") return;
  const periods = db.prepare(`SELECT DISTINCT year_jalali AS year, month_num AS month FROM ${table} WHERE year_jalali IS NOT NULL AND month_num IS NOT NULL ORDER BY year_jalali DESC, month_num DESC LIMIT 3`).all() as Array<{ year: number; month: number }>;
  if (!periods.length) { clauses.push("1=0"); return; }
  if (scope === "latest" || scope === "previous") {
    const newest = periods[0];
    const selected = scope === "latest" ? newest : { year: newest.month === 1 ? newest.year - 1 : newest.year, month: newest.month === 1 ? 12 : newest.month - 1 };
    if (!selected) { clauses.push("1=0"); return; }
    clauses.push("year_jalali=@periodYear AND month_num=@periodMonth"); params.periodYear = selected.year; params.periodMonth = selected.month;
  } else {
    const keys = periods.map((period, index) => { params[`period${index}`] = period.year * 100 + period.month; return `@period${index}`; });
    clauses.push(`(year_jalali*100+month_num) IN (${keys.join(",")})`);
  }
}

function roleClause(db: Database.Database, metric: MetricDefinition, role: SemanticPersonRole | null, clauses: string[], params: Record<string, string | number>) {
  if (!role) return;
  if (metric.source === "pnl_detail") { clauses.push("person_role=@personRole"); params.personRole = role; return; }
  if (metric.source === "targets") { clauses.push("target_type=@targetType"); params.targetType = role; return; }
  if (metric.source !== "sales_lines") return;
  const recognized = (db.prepare("SELECT DISTINCT employee FROM sales_lines WHERE TRIM(COALESCE(employee,''))<>''").all() as Array<{ employee: string }>).map((row) => row.employee).filter((name) => classifySalesPerson(name) === role);
  if (!recognized.length) return;
  const placeholders = recognized.map((name, index) => { params[`person${index}`] = name; return `@person${index}`; });
  clauses.push(`employee IN (${placeholders.join(",")})`);
}

function requestScope(db: Database.Database, metric: MetricDefinition, request: MetricRequest, filters: readonly ScopedFilter[], clauses: string[], params: Record<string, string | number>) {
  periodClause(db, metric.source, request.period, clauses, params);
  if (request.year !== undefined) { clauses.push("year_jalali=@exactYear"); params.exactYear = request.year; }
  if (request.month !== undefined) { clauses.push("month_num=@exactMonth"); params.exactMonth = request.month; }
  filters.forEach((filter, index) => { clauses.push(`${metric.dimensions[filter.field]}=@scopeFilter${index}`); params[`scopeFilter${index}`] = filter.value; });
}

function queryRepeatOrDependency(db: Database.Database, metric: MetricDefinition, dimension: SemanticDimensionId, request: MetricRequest, role: SemanticPersonRole | null, filters: readonly ScopedFilter[]): Map<string, number> {
  const dimensionExpression = metric.dimensions[dimension]; if (!dimensionExpression) return new Map();
  const clauses: string[] = ["TRIM(COALESCE(customer_code,''))<>''"]; const params: Record<string, string | number> = {};
  requestScope(db, metric, request, filters, clauses, params); roleClause(db, metric, role, clauses, params);
  const where = `WHERE ${clauses.join(" AND ")}`;
  const sql = metric.id === "sales.repeat_rate" ? `
    WITH customer_sales AS (SELECT ${dimensionExpression} label, customer_code, COUNT(DISTINCT invoice_key) invoices FROM sales_lines ${where} GROUP BY ${dimensionExpression},customer_code)
    SELECT label, SUM(CASE WHEN invoices>=2 THEN 1 ELSE 0 END)*100.0/NULLIF(COUNT(*),0) value FROM customer_sales GROUP BY label`
    : `WITH customer_sales AS (SELECT ${dimensionExpression} label, customer_code, SUM(net_amount) amount FROM sales_lines ${where} GROUP BY ${dimensionExpression},customer_code),
      ranked AS (SELECT label,amount,ROW_NUMBER() OVER(PARTITION BY label ORDER BY amount DESC) rn FROM customer_sales)
      SELECT label,SUM(CASE WHEN rn<=5 THEN amount ELSE 0 END)*100.0/NULLIF(SUM(amount),0) value FROM ranked GROUP BY label`;
  const rows = db.prepare(sql).all(params) as Array<{ label: unknown; value: number }>;
  return new Map(rows.map((row): [string, number] => [normalizedLabel(row.label), Number(row.value)]).filter(([label, value]) => Boolean(label) && Number.isFinite(value)));
}

/** The provenance reader shares the exact allowlisted period/role predicates. */
export function compositeSourceScope(raw: Record<string, unknown>, db: Database.Database, role: AppRole, table: string) {
  const plan = validatePlan(raw, role);
  if (!plan) return { clause: "1=0", params: {} as Record<string, string | number> };
  const params: Record<string, string | number> = {};
  const alternatives = plan.metrics.flatMap((request, index) => {
    const ids = request.metric === "targets.achievement" ? ["targets.target_qty", "sales.quantity"] : [request.metric];
    return ids.flatMap((id) => {
      const metric = METRIC_BY_ID.get(id)!;
      if (metric.source !== table) return [];
      const clauses: string[] = []; const local: Record<string, string | number> = {};
      requestScope(db, metric, request, plan.filters ?? [], clauses, local); roleClause(db, metric, plan.role, clauses, local);
      const prefix = `trace${index}_${id.startsWith("sales") ? "s" : "m"}_`;
      Object.entries(local).forEach(([key, value]) => { params[prefix + key] = value; });
      return [`(${(clauses.join(" AND ") || "1=1").replace(/@(\w+)/g, (_, key) => `@${prefix}${key}`)})`];
    });
  });
  return { clause: alternatives.length ? `(${alternatives.join(" OR ")})` : "1=0", params };
}

function queryMetric(db: Database.Database, request: MetricRequest, dimension: SemanticDimensionId, role: SemanticPersonRole | null, filters: readonly ScopedFilter[] = []): Map<string, number> {
  const metric = METRIC_BY_ID.get(request.metric)!;
  if (metric.id === "targets.achievement") {
    const targets = queryMetric(db, { ...request, metric: "targets.target_qty" }, dimension, role, filters);
    const actual = queryMetric(db, { ...request, metric: "sales.quantity" }, dimension, role, filters);
    return new Map([...targets.entries()].flatMap(([label, target]) => target && actual.has(label) ? [[label, actual.get(label)! * 100 / target] as [string, number]] : []));
  }
  if (metric.id === "sales.repeat_rate" || metric.id === "sales.top5_dependency") return queryRepeatOrDependency(db, metric, dimension, request, role, filters);
  const dimensionExpression = metric.dimensions[dimension]; if (!dimensionExpression) return new Map();
  const expression = dimension === "period" && (request.period !== "all" || request.month !== undefined) ? "'کل'" : dimensionExpression;
  const clauses: string[] = []; const params: Record<string, string | number> = {};
  requestScope(db, metric, request, filters, clauses, params); roleClause(db, metric, role, clauses, params);
  const sql = `SELECT ${expression} label, ${metric.expression} value FROM ${metric.source} ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""} GROUP BY ${expression} HAVING value IS NOT NULL`;
  const rows = db.prepare(sql).all(params) as Array<{ label: unknown; value: number }>;
  return new Map(rows.map((row): [string, number] => [normalizedLabel(row.label), Number(row.value)]).filter(([label, value]) => Boolean(label) && Number.isFinite(value)));
}

function evaluate(expression: Expression, row: Readonly<Record<string, number>>, aggregates: ReadonlyMap<string, { sum: number; average: number }>): number | null {
  if ("aggregate" in expression) return aggregates.get(expression.ref)?.[expression.aggregate] ?? null;
  if ("ref" in expression) return Number.isFinite(row[expression.ref]) ? row[expression.ref] : null;
  if ("value" in expression) return expression.value;
  const left = evaluate(expression.left, row, aggregates); const right = evaluate(expression.right, row, aggregates);
  if (left === null || right === null || ((expression.op === "divide" || expression.op === "ratio" || expression.op === "percent_change") && right === 0)) return null;
  const value = expression.op === "add" ? left + right : expression.op === "subtract" ? left - right : expression.op === "multiply" ? left * right
    : expression.op === "percent_change" ? (left - right) * 100 / Math.abs(right) : expression.op === "ratio" ? left * 100 / right : left / right;
  return Number.isFinite(value) ? value : null;
}

function pearsonCorrelation(rows: Array<Record<string, string | number>>, leftKey: string, rightKey: string): number | null {
  const pairs = rows.map((row) => [Number(row[leftKey]), Number(row[rightKey])] as const)
    .filter(([left, right]) => Number.isFinite(left) && Number.isFinite(right));
  if (pairs.length < 2) return null;
  const leftMean = pairs.reduce((sum, [left]) => sum + left, 0) / pairs.length;
  const rightMean = pairs.reduce((sum, [, right]) => sum + right, 0) / pairs.length;
  let covariance = 0; let leftVariance = 0; let rightVariance = 0;
  for (const [left, right] of pairs) {
    const leftDelta = left - leftMean; const rightDelta = right - rightMean;
    covariance += leftDelta * rightDelta;
    leftVariance += leftDelta ** 2; rightVariance += rightDelta ** 2;
  }
  const denominator = Math.sqrt(leftVariance * rightVariance);
  if (!denominator) return null;
  const coefficient = covariance / denominator;
  return Number.isFinite(coefficient) ? Math.max(-1, Math.min(1, coefficient)) * 100 : null;
}

function execute(plan: CompositePlan, db: Database.Database): SemanticCalculationResult | null {
  const maps = new Map(plan.metrics.map((request) => [request.key, queryMetric(db, request, plan.dimension, plan.role, plan.filters)]));
  const first = maps.get(plan.metrics[0].key); if (!first?.size) return null;
  let labels = [...first.keys()].filter((label) => plan.metrics.every((request) => maps.get(request.key)?.has(label)));
  let rows: Array<Record<string, string | number>> = labels.map((label) => {
    const row: Record<string, string | number> = { label };
    for (const request of plan.metrics) row[request.key] = maps.get(request.key)!.get(label)!;
    return row;
  });
  if (plan.labelContains) rows = rows.filter((row) => normalizedLabel(row.label).includes(plan.labelContains!));
  for (const derived of plan.derived) {
    const availableKeys = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => key !== "label")))];
    const aggregates = new Map(availableKeys.map((key) => {
      const values = rows.map((row) => Number(row[key])).filter(Number.isFinite);
      const sum = values.reduce((total, value) => total + value, 0);
      return [key, { sum, average: values.length ? sum / values.length : 0 }];
    }));
    rows.forEach((row) => { const value = evaluate(derived.expression, row as Record<string, number>, aggregates); if (value !== null) row[derived.key] = value; });
  }
  rows = rows.filter((row) => plan.derived.every((derived) => Number.isFinite(Number(row[derived.key]))));
  if (plan.score) {
    const ranges = new Map(plan.score.components.map((component) => {
      const values = rows.map((row) => Number(row[component.ref])).filter(Number.isFinite);
      return [component.ref, { min: Math.min(...values), max: Math.max(...values) }];
    }));
    rows.forEach((row) => {
      row[plan.score!.key] = plan.score!.components.reduce((total, component) => {
        const range = ranges.get(component.ref)!; const raw = Number(row[component.ref]);
        const normalized = range.max === range.min ? 50 : (raw - range.min) * 100 / (range.max - range.min);
        return total + (component.direction === "high" ? normalized : 100 - normalized) * component.weight;
      }, 0);
    });
  }
  if (plan.scenario) {
    const ranked = [...rows].sort((a, b) => Number(b[plan.scenario!.source]) - Number(a[plan.scenario!.source]));
    const target = ranked[plan.scenario.targetRank - 1];
    rows.forEach((row) => { row[plan.scenario!.outputKey] = Number(row[plan.scenario!.source]) * (row === target ? 1 + plan.scenario!.changePct / 100 : 1); });
  }
  const averages = new Map<string, number>();
  plan.conditions.forEach((condition) => {
    if ("aggregate" in condition.right) {
      const ref = condition.right.ref;
      averages.set(ref, rows.reduce((sum, row) => sum + Number(row[ref]), 0) / Math.max(rows.length, 1));
    }
  });
  rows = rows.filter((row) => plan.conditions.every((condition) => {
    const left = Number(row[condition.left]);
    const right = "value" in condition.right ? condition.right.value : "aggregate" in condition.right ? averages.get(condition.right.ref)! : Number(row[condition.right.ref]);
    return condition.op === "gt" ? left > right : condition.op === "gte" ? left >= right : condition.op === "lt" ? left < right : condition.op === "lte" ? left <= right : left === right;
  }));
  const correlationValue = plan.correlation ? pearsonCorrelation(rows, plan.correlation.left, plan.correlation.right) : null;
  rows.sort((a, b) => (Number(a[plan.orderBy]) - Number(b[plan.orderBy])) * (plan.order === "asc" ? 1 : -1));
  rows = rows.slice(0, plan.limit);
  if (!rows.length) {
    const generatedAt = new Date().toISOString();
    return {
      reply: `محاسبه «${plan.title}» کامل انجام شد، اما هیچ موردی همه شرط‌های درخواست‌شده را هم‌زمان نداشت. شرطی حذف نشده و پاسخ بدون داده‌سازی است.`,
      measures: plan.metrics.map((item) => item.metric), dimension: plan.dimension,
      presentation: {
        id: `composite-empty-${Date.now()}`, topic: plan.metrics.some((item) => item.metric.startsWith("profit.")) ? "pnl" : "sales",
        executionRecipe: { kind: "composite", question: plan.title, plan: { ...plan } },
        title: plan.title, summary: "هیچ ردیفی منطبق با تمام شرط‌ها یافت نشد.", generatedAt,
        sourceLabel: "AI Composite Planner + موتور محاسبات قطعی TeaShop",
        widgets: [{ type: "table", title: `${plan.title} — بدون مورد منطبق`, columns: [{ key: "label", label: "نتیجه", unit: "text" }], rows: [] }],
        explainability: { method: "deterministic-metrics", evidence: plan.metrics.map((item) => { const metric = METRIC_BY_ID.get(item.metric)!; return { metricId: metric.id, label: metric.label, definition: `Measure پایه با دامنه دوره ${item.period}`, formula: metric.formula, source: `management.db / ${metric.source}`, asOf: generatedAt }; }), caveats: ["هیچ شرطی برای تولید پاسخ حذف نشد.", "نبود ردیف منطبق با نبود داده پایه تفاوت دارد؛ Measureهای پایه با موفقیت محاسبه شدند."] },
      },
    };
  }
  const labelsByKey = new Map<string, { label: string; unit: SemanticUnit }>();
  plan.metrics.forEach((request) => { const metric = METRIC_BY_ID.get(request.metric)!; labelsByKey.set(request.key, { label: `${metric.label}${request.period === "all" ? "" : ` (${request.period})`}`, unit: metric.unit }); });
  plan.derived.forEach((derived) => labelsByKey.set(derived.key, { label: derived.label, unit: derived.unit }));
  if (plan.score) labelsByKey.set(plan.score.key, { label: plan.score.label, unit: "percent" });
  if (plan.scenario) labelsByKey.set(plan.scenario.outputKey, { label: plan.scenario.label, unit: labelsByKey.get(plan.scenario.source)?.unit ?? "count" });
  const outputKeys = [...labelsByKey.keys()]; const orderDefinition = labelsByKey.get(plan.orderBy)!;
  const table: TableWidget = { type: "table", title: `${plan.title} — جزئیات`, columns: [
    { key: "rank", label: "رتبه", unit: "count" }, { key: "label", label: "بُعد", unit: "text" },
    ...outputKeys.map((key) => ({ key, label: labelsByKey.get(key)!.label, unit: labelsByKey.get(key)!.unit })),
  ], rows: rows.map((row, index) => ({ rank: index + 1, ...row })) };
  const chart: ChartWidget = { type: "chart", chartType: plan.dimension === "period" ? "line" : "bar", title: plan.title,
    labels: rows.map((row) => String(row.label)), series: [{ metricId: plan.orderBy, name: orderDefinition.label, values: rows.map((row) => Number(row[plan.orderBy])), unit: orderDefinition.unit }] };
  const summary = rows.slice(0, 5).map((row, index) => `${index + 1}) ${row.label}: ${formatSemanticValue(Number(row[plan.orderBy]), orderDefinition.unit)}`).join("؛ ");
  const generatedAt = new Date().toISOString(); const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: plan.orderBy, title: `رتبه اول: ${rows[0].label}`, value: Number(rows[0][plan.orderBy]), unit: orderDefinition.unit }, chart, table,
  ];
  if (plan.correlation && correlationValue !== null) widgets.unshift({ type: "kpi", metricId: "correlation", title: plan.correlation.label, value: correlationValue, unit: "percent" });
  const correlationText = plan.correlation
    ? correlationValue === null ? " ضریب همبستگی به‌دلیل تعداد ناکافی رکورد یا نبود پراکندگی در یکی از شاخص‌ها قابل محاسبه نبود."
      : ` ${plan.correlation.label}: ${formatSemanticValue(correlationValue, "percent")}.`
    : "";
  return { reply: `تحلیل ترکیبی «${plan.title}» روی داده قطعی اجرا شد.${correlationText} ${summary}`, measures: plan.metrics.map((item) => item.metric), dimension: plan.dimension,
    presentation: { id: `composite-${Date.now()}`, topic: plan.metrics.some((item) => item.metric.startsWith("profit.")) ? "pnl" : plan.metrics.some((item) => item.metric.startsWith("receivables.")) ? "receivables" : "sales",
      executionRecipe: { kind: "composite", question: plan.title, plan: { ...plan } },
      appliedContext: { period: [...new Set(plan.metrics.map((metric) => metric.year !== undefined || metric.month !== undefined ? `${metric.year ?? "همه سال‌ها"}/${metric.month ?? "همه ماه‌ها"}` : metric.period))].join("، "), filters: [plan.role, plan.labelContains, ...(plan.filters ?? []).map(filter => `${filter.field}: ${filter.value}`)].filter((item): item is string => Boolean(item)) },
      title: plan.title, summary, generatedAt, sourceLabel: "AI Composite Planner + موتور محاسبات قطعی TeaShop", widgets,
      explainability: { method: "deterministic-metrics", evidence: plan.metrics.map((item) => { const metric = METRIC_BY_ID.get(item.metric)!; return { metricId: metric.id, label: metric.label, definition: `Measure پایه با دامنه دوره ${item.period}`, formula: metric.formula, source: `management.db / ${metric.source}`, asOf: generatedAt }; }),
        caveats: ["مدل زبانی فقط برنامه allowlist را ساخته؛ همه اعداد، دوره‌ها، نسبت‌ها، رتبه‌ها و سناریوها در سرور محاسبه شده‌اند.", "ردیف‌ها فقط وقتی ترکیب شده‌اند که برچسب بُعد در تمام Measureهای درخواست‌شده مشترک بوده است.", ...(plan.correlation ? ["رابطه خطی با ضریب همبستگی پیرسون روی ردیف‌های منطبق و پیش از محدودسازی تعداد نتایج محاسبه شده است؛ همبستگی به‌تنهایی رابطه علّی را ثابت نمی‌کند."] : [])] } } };
}

function plannerPrompt(message: string, role: AppRole): string {
  const metrics = METRICS.filter((metric) => role === "owner" || !PROFIT_PATTERN.test(metric.id)).map(({ id, label, unit, dimensions, formula }) => ({ id, label, unit, dimensions: Object.keys(dimensions), formula }));
  return [
    "You are a Persian BI composite analysis planner. Return exactly one JSON object; never SQL, prose, or calculated values.",
    "Use kind=composite only when the request can be represented with the allowlisted metrics. Otherwise return {kind:'unsupported'}.",
    "Schema: {kind:'composite',title,dimension:'employee|center|product|customer|group|period',role:'visitor|cashier|channel|null',labelContains:string|null,metrics:[{key,metric,period:'all|latest|previous|recent3'}],derived:[{key,label,expression,unit:'rial|count|percent'}],conditions:[{left,op:'gt|gte|lt|lte|eq',right:{value:number}|{ref:key}|{aggregate:'average',ref:key}}],score:null|{key,label,components:[{ref,weight,direction:'high|low'}]},scenario:null|{source,targetRank,changePct,outputKey,label},correlation:null|{left:key,right:key,label},orderBy:key,order:'asc|desc',limit}.",
    "Expression nodes are {ref:key}, {value:number}, {aggregate:'sum|average',ref:key}, or {op:'add|subtract|multiply|divide|ratio|percent_change',left,right}. ratio and percent_change already return percent. Share of total is ratio(ref, aggregate sum of ref).",
    "For growth request two aliases of the same metric using latest and previous and derive percent_change. For weighted scoring use score. For what-if use scenario. For above/below average use conditions aggregate average. For relationship/correlation between two measures use correlation.",
    "Every requested component must be represented. Do not silently omit a metric. Metric catalog:", JSON.stringify(metrics), "User request:", message,
    "Optional exact period on each metrics item: year (Jalali), month (1..12), with period='all'. Optional top-level filters:[{field:'center|employee|product|customer|group',value:string}], applied to every source before aggregation. Never substitute labelContains (a post-aggregation label filter) for a source filter. If any requested filter is unsupported across these sources, return unsupported.",
  ].join("\n");
}

function offlinePlan(message: string, role: AppRole): CompositePlan | null {
  const text = normalizeText(message);
  const dimension: SemanticDimensionId = /هورکا/.test(text) && /وابستگی|مشتریان برتر/.test(text) ? "center"
    : /گروه (?:کالا|محصول)/.test(text) ? "group"
    : /محصول|کالا/.test(text) ? "product"
      : /مرکز فروش|شعبه|شعب|فروشگاه|کانال/.test(text) ? "center"
        : /ویزیتور|بازاریاب|صندوق ?دار|کارمند|پرسنل|نفر/.test(text) ? "employee"
          : /مشتری/.test(text) && !/مشتریان برتر/.test(text) ? "customer"
            : /ماه|دوره|سال|روند/.test(text) ? "period" : "employee";
  const roleFilter: SemanticPersonRole | null = /ویزیتور|بازاریاب|(?:پرسنل.*هورکا)/.test(text) ? "visitor"
    : /صندوق ?دار/.test(text) ? "cashier" : /ایکامرس|ای ?کامرس|کال ?سنتر|ریتیل/.test(text) ? "channel" : null;
  const candidates: Array<[RegExp, string, string]> = [
    [/وابستگی.*(?:5|پنج).*مشتری|مشتریان برتر/, "dependency", "sales.top5_dependency"],
    [/نرخ (?:تکرار|بازگشت)|تکرار خرید/, "repeat", "sales.repeat_rate"],
    [/میانگین (?:قیمت|نرخ) واحد|قیمت متوسط/, "unit_price", "sales.avg_unit_price"],
    [/میانگین ارزش فاکتور|ارزش متوسط فاکتور|aov/, "aov", "sales.aov"],
    [/تعداد مشتری|مشتری یکتا|مشتریان فعال|رشد مشتری/, "customers", "sales.unique_customers"],
    [/تعداد فاکتور|تکرار خرید/, "invoices", "sales.invoice_count"],
    [/فروش تعدادی|تعداد فروش|حجم فروش|مقدار فروش/, "quantity", "sales.quantity"],
    [/فروش خالص/, "net_sales", "profit.net_sales"],
    [/فروش ریالی|مبلغ فروش|(?<!خالص )فروش/, "sales", "sales.net_amount"],
    [/حاشیه سود ناخالص/, "gross_margin", "profit.gross_margin"],
    [/حاشیه سود|نسبت سود/, "margin", "profit.net_margin"],
    [/سود ناخالص/, "gross_profit", "profit.gross_profit"],
    [/سود خالص|سود ویژه|پرسود|سهم سود/, "profit", "profit.net_profit"],
    [/نرخ وصول|درصد وصول|وصول مطالبات/, "collection", "receivables.collection_rate"],
    [/dso|سن بدهی|روز وصول/, "dso", "receivables.dso"],
    [/مانده مطالبات|مطالبات باز|پرداخت نشده|بدهی/, "unpaid", "receivables.unpaid"],
    [/تحقق تارگت|تحقق هدف|درصد تارگت|درصد هدف/, "target", "targets.achievement"],
    [/تارگت تعدادی|هدف تعدادی/, "target_qty", "targets.target_qty"],
  ];
  const selected: Array<{ key: string; metric: string }> = [];
  for (const [pattern, key, metric] of candidates) {
    if (!pattern.test(text) || selected.some((item) => item.metric === metric)) continue;
    if (role !== "owner" && PROFIT_PATTERN.test(metric)) continue;
    selected.push({ key, metric });
  }
  if (!selected.length) return null;
  const futureInflation = /تورم/.test(text) && /آینده|ماه (?:بعد|آتی)/.test(text);
  const growthRequested = !futureInflation && /رشد|کاهش|تغییر|ماه قبل|دوره قبل/.test(text);
  const growthTargets = selected.filter((item) => {
    if (item.metric === "sales.net_amount") return /رشد فروش|فروش ریالی.*(?:رشد|کاهش|افت)|(?:رشد|کاهش|افت).*فروش ریالی|ماه قبل/.test(text) || (!/فروش تعدادی|فروش ریالی/.test(text) && /فروش.*(?:رشد|کاهش)|(?:رشد|کاهش).*فروش/.test(text));
    if (item.metric === "sales.quantity") return /(?:تعدادی|حجم|مقدار)(?:[^،؛]{0,20})(?:رشد|کاهش|افت)|(?:رشد|کاهش|افت)(?:[^،؛]{0,20})(?:تعدادی|حجم|مقدار)/.test(text);
    if (item.metric === "sales.unique_customers") return /رشد مشتری/.test(text);
    if (item.metric === "sales.invoice_count") return /رشد (?:خرید|فاکتور)|تعداد خرید.*(?:رشد|کاهش|افت)|(?:رشد|کاهش|افت).*تعداد خرید/.test(text);
    if (item.metric === "sales.aov") return /aov.*(?:رشد|کاهش|افت)|میانگین.*فاکتور.*(?:رشد|کاهش|افت)/.test(text);
    if (item.metric === "sales.avg_unit_price") return /تغییر (?:قیمت|نرخ)|قیمت متوسط.*(?:رشد|کاهش|افت)|(?:رشد|کاهش|افت).*قیمت/.test(text);
    if (item.metric === "profit.net_margin") return /حاشیه سود.*(?:رشد|کاهش|افت)|(?:رشد|کاهش|افت).*حاشیه سود/.test(text);
    return false;
  });
  const metrics: MetricRequest[] = [];
  const derived: DerivedRequest[] = [];
  for (const item of selected) {
    if (growthRequested && growthTargets.includes(item)) {
      metrics.push({ key: `${item.key}_now`, metric: item.metric, period: "latest" }, { key: `${item.key}_prev`, metric: item.metric, period: "previous" });
      derived.push({ key: `${item.key}_growth`, label: `رشد ${METRIC_BY_ID.get(item.metric)!.label}`, expression: { op: "percent_change", left: { ref: `${item.key}_now` }, right: { ref: `${item.key}_prev` } }, unit: "percent" });
    } else metrics.push({ key: item.key, metric: item.metric, period: futureInflation || /ماه (?:جاری|آخر|اخیر)|آخرین ماه/.test(text) ? "latest" : /سه ماه/.test(text) ? "recent3" : "all" });
  }
  if (/به ازای (?:هر )?مشتری|سرانه.*مشتری/.test(text)) {
    if (!metrics.some((item) => item.key === "sales")) metrics.push({ key: "sales", metric: "sales.net_amount", period: "latest" });
    if (!metrics.some((item) => item.key === "customers")) metrics.push({ key: "customers", metric: "sales.unique_customers", period: "latest" });
    derived.push({ key: "sales_per_customer", label: "فروش به ازای مشتری", expression: { op: "divide", left: { ref: "sales" }, right: { ref: "customers" } }, unit: "rial" });
  }
  if (/تقسیم/.test(text)) {
    const salesKey = metrics.find((item) => item.metric === "sales.net_amount")?.key;
    const customerKey = metrics.find((item) => item.metric === "sales.unique_customers")?.key;
    if (salesKey && customerKey && !derived.some((item) => item.key === "sales_per_customer")) derived.push({ key: "sales_per_customer", label: "فروش به ازای مشتری", expression: { op: "divide", left: { ref: salesKey }, right: { ref: customerKey } }, unit: "rial" });
  }
  if (/سهم/.test(text)) {
    for (const metric of metrics.filter((item) => !item.key.endsWith("_prev"))) {
      const shareKey = `${metric.key}_share`.slice(0, 40);
      if (!derived.some((item) => item.key === shareKey)) derived.push({ key: shareKey, label: `سهم ${METRIC_BY_ID.get(metric.metric)!.label}`, expression: { op: "ratio", left: { ref: metric.key }, right: { aggregate: "sum", ref: metric.key } }, unit: "percent" });
    }
  }
  if (futureInflation) {
    const salesMetric = metrics.find((item) => item.metric === "sales.net_amount");
    if (salesMetric) {
      const percentages = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)/g)].map((match) => Number(match[1]));
      const inflation = percentages[0] ?? 0; const realGrowth = /رشد واقعی/.test(text) ? percentages[1] ?? 0 : 0;
      derived.push({ key: "nominal_forecast", label: "فروش اسمی موردنیاز", expression: { op: "multiply", left: { op: "multiply", left: { ref: salesMetric.key }, right: { value: 1 + inflation / 100 } }, right: { value: 1 + realGrowth / 100 } }, unit: "rial" });
    }
  }
  let score: ScoreRequest | null = null;
  if (/امتیاز|نرمال/.test(text) && metrics.length >= 2) {
    const scoreRefs = selected.flatMap((selectedMetric) => {
      const growthKey = `${selectedMetric.key}_growth`;
      if (derived.some((item) => item.key === growthKey)) return [growthKey];
      const base = metrics.find((item) => item.metric === selectedMetric.metric && !item.key.endsWith("_prev"));
      return base ? [base.key] : [];
    }).filter((key, index, all) => all.indexOf(key) === index);
    if (scoreRefs.length < 2) return null;
    const explicitWeights = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)/g)].map((match) => Number(match[1]));
    const weightValues = explicitWeights.length >= scoreRefs.length ? explicitWeights.slice(-scoreRefs.length) : scoreRefs.map(() => 1);
    const total = weightValues.reduce((sum, value) => sum + value, 0) || 1;
    const riskScore = /ریسک/.test(text);
    score = { key: "score", label: riskScore ? "امتیاز ریسک" : "امتیاز ترکیبی", components: scoreRefs.map((ref, index) => ({
      ref,
      weight: weightValues[index] / total,
      direction: riskScore ? (/dso|unpaid/.test(ref) ? "high" : "low") : /dso|unpaid/.test(ref) ? "low" : "high",
    })) };
  }
  let scenario: ScenarioRequest | null = null;
  const scenarioMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)[^\n]*(کاهش|کم|افت|افزایش|رشد|زیاد)/);
  const dependencyMetric = metrics.find((item) => item.metric === "sales.top5_dependency");
  if (dependencyMetric && scenarioMatch && /کاهش|کم|افت/.test(scenarioMatch[2])) {
    let salesMetric = metrics.find((item) => item.metric === "sales.net_amount");
    if (!salesMetric) { salesMetric = { key: "sales", metric: "sales.net_amount", period: "latest" }; metrics.push(salesMetric); }
    derived.push({ key: "scenario_sales", label: "فروش پس از افت مشتریان برتر", expression: { op: "multiply", left: { ref: salesMetric.key }, right: { op: "subtract", left: { value: 1 }, right: { op: "multiply", left: { op: "divide", left: { ref: dependencyMetric.key }, right: { value: 100 } }, right: { value: Number(scenarioMatch[1]) / 100 } } } }, unit: "rial" });
  } else if (!futureInflation && /اگر|سناریو/.test(text) && scenarioMatch) {
    const source = score?.key ?? derived.at(-1)?.key ?? metrics[0].key;
    const negative = /کاهش|کم|افت/.test(scenarioMatch[2]);
    scenario = { source, targetRank: Number(text.match(/نفر\s*(\d+)/)?.[1] ?? 1), changePct: Number(scenarioMatch[1]) * (negative ? -1 : 1), outputKey: "scenario_value", label: "مقدار پس از سناریو" };
  }
  const conditions: ConditionRequest[] = [];
  const marginKey = derived.find((item) => item.key.includes("margin") && item.key.endsWith("_growth"))?.key ?? metrics.find((item) => item.key.includes("margin"))?.key;
  if (marginKey && /(?:حاشیه سود)?.*(?:زیر|کمتر از|پایین تر از) میانگین/.test(text)) conditions.push({ left: marginKey, op: "lt", right: { aggregate: "average", ref: marginKey } });
  const growthKeys = derived.filter((item) => item.key.endsWith("_growth"));
  const requestedPositivePrefix = /تعداد خرید.*(?:رشد|افزایش)|(?:رشد|افزایش).*تعداد خرید/.test(text) ? "invoices_"
    : /(?:تعدادی|حجم|مقدار).*(?:رشد|افزایش)|(?:رشد|افزایش).*(?:تعدادی|حجم|مقدار)/.test(text) ? "quantity_"
      : /مشتری.*(?:رشد|افزایش)|(?:رشد|افزایش).*مشتری/.test(text) ? "customers_"
        : /حاشیه.*(?:رشد|افزایش)|(?:رشد|افزایش).*حاشیه/.test(text) ? "margin_"
          : /aov.*(?:رشد|افزایش)|(?:رشد|افزایش).*aov/.test(text) ? "aov_" : "sales_";
  const positiveGrowth = growthKeys.find((item) => item.key.startsWith(requestedPositivePrefix)) ?? growthKeys[0];
  const negativeGrowth = growthKeys.find((item) => (item.key.startsWith("aov_") && /aov.*(?:کاهش|افت)|(?:کاهش|افت).*aov/.test(text)) || (item.key.startsWith("quantity_") && /تعدادی.*(?:کاهش|افت)|(?:کاهش|افت).*تعدادی/.test(text)) || (item.key.startsWith("sales_") && /ریالی.*(?:کاهش|افت)|(?:کاهش|افت).*ریالی/.test(text)) || (item.key.startsWith("margin_") && /حاشیه.*(?:کاهش|افت)|(?:کاهش|افت).*حاشیه/.test(text)));
  if (positiveGrowth && /رشد کرده|رشد مثبت|افزایش یافته/.test(text)) conditions.push({ left: positiveGrowth.key, op: "gt", right: { value: 0 } });
  if (negativeGrowth && /کاهش یافته|افت کرده|رشد منفی|افت حاشیه/.test(text)) conditions.push({ left: negativeGrowth.key, op: "lt", right: { value: 0 } });
  const debtShare = derived.find((item) => item.key === "unpaid_share")?.key;
  const salesShare = derived.find((item) => item.key === "sales_share")?.key;
  if (debtShare && salesShare && /سهم بدهی.*(?:بیشتر|بالاتر).*سهم فروش/.test(text)) conditions.push({ left: debtShare, op: "gt", right: { ref: salesShare } });
  let correlation: CorrelationRequest | null = null;
  if (/رابطه|همبستگی|اثر.*بر/.test(text)) {
    const correlationKeys = metrics.filter((item) => !item.key.endsWith("_prev")).map((item) => item.key);
    if (correlationKeys.length >= 2) {
      const repeatKey = metrics.find((item) => item.metric === "sales.repeat_rate")?.key;
      const aovKey = metrics.find((item) => item.metric === "sales.aov")?.key;
      const left = repeatKey && aovKey ? repeatKey : correlationKeys[0];
      const right = repeatKey && aovKey ? aovKey : correlationKeys.find((key) => key !== left)!;
      correlation = { left, right, label: "ضریب همبستگی پیرسون" };
    }
  }
  const orderBy = scenario?.outputKey ?? score?.key ?? derived.at(-1)?.key ?? metrics[0].key;
  const requestedLimit = text.match(/(?:برتر|اول|بالا|پایین|تاپ)\s*(\d{1,2})/)?.[1]
    ?? text.match(/(\d{1,2})\s*(?:نفر|مورد|مرکز|ویزیتور|محصول|مشتری)?\s*(?:برتر|اول|بالا|پایین|تاپ)/)?.[1];
  const wordLimitMatch = text.match(/(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)\s*(?:نفر|مورد|مرکز|ویزیتور|محصول|مشتری)?\s*(?:برتر|اول|بالا|پایین|تاپ)/)?.[1];
  const wordLimits: Record<string, number> = { یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10 };
  const limit = Math.min(50, Math.max(1, requestedLimit ? Number(requestedLimit) : wordLimitMatch ? wordLimits[wordLimitMatch] : 10));
  const labelContains = /هورکا/.test(text) && dimension === "center" ? "هورکا" : null;
  return { kind: "composite", title: "تحلیل ترکیبی سفارشی", dimension, role: roleFilter, metrics, derived, conditions, score, scenario, correlation, labelContains, orderBy, order: /کمترین|ضعیف|بدترین|پایین ترین/.test(text) ? "asc" : "desc", limit };
}

export async function planAndExecuteCompositeAnalysis(message: string, db: Database.Database, provider: AiProvider | null, role: AppRole, proposedPlan?: Record<string, unknown>): Promise<SemanticCalculationResult | null> {
  if (!shouldUseCompositePlanner(message)) return null;
  let plan: CompositePlan | null = null;
  const scopeIssues = (value: CompositePlan): string[] => {
    const text = normalizeText(message); const issues: string[] = [];
    for (const [pattern, center] of [[/ایکامرس|ای ?کامرس|e-?commerce/i, "e-commerce"], [/هورکا/, "هورکا"]] as const) {
      if (pattern.test(text) && !value.filters?.some(filter => filter.field === "center" && filter.value === center)
        && !(value.dimension === "center" && value.labelContains === center)) issues.push(`missing-source-filter:${center}`);
    }
    const year = text.match(/\b(1[34]\d{2})\b/)?.[1];
    if (year && !value.metrics.every(metric => metric.year === Number(year))) issues.push("explicit-year-not-preserved");
    const names = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
    const months = names.flatMap((name, index) => new RegExp(`(?:^|[\\s،])${name}(?=$|[\\s،؟?])`).test(text) ? [index + 1] : []);
    if (months.some(month => !value.metrics.some(metric => metric.month === month))) issues.push("explicit-month-not-preserved");
    if (/ماه (?:قبل|گذشته|پیش)/.test(text) && !months.length && !value.metrics.some(metric => metric.period === "previous")) issues.push("previous-period-not-preserved");
    return issues;
  };
  if (proposedPlan) {
    plan = validatePlan(proposedPlan, role);
    if (plan && scopeIssues(plan).length) plan = null;
  } else if (provider) {
    const messages: import("../ai/provider").AiMessage[] = [
      { role: "system", content: "Return valid JSON only. You plan; the deterministic server calculates every number." },
      { role: "user", content: plannerPrompt(message, role) },
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      const content = await provider.complete({ messages, temperature: 0, maxTokens: 3000, responseFormat: "json_object" });
      const raw = parseObject(content);
      if (raw?.kind === "unsupported") return null;
      plan = validatePlan(raw, role);
      const issues = plan ? scopeIssues(plan) : ["invalid-allowlist-schema"];
      if (plan && !issues.length) break;
      plan = null;
      messages.push({ role: "assistant", content }, { role: "user", content: `Plan rejected: ${issues.join(", ")}. Preserve all requested periods and source filters; otherwise return {"kind":"unsupported"}.` });
    }
    // A rejected model plan must not silently become a keyword-only approximation.
  } else {
    plan = offlinePlan(message, role);
    if (plan && scopeIssues(plan).length) plan = null;
  }
  if (plan && isOverallPnlQuestion(message)) plan = { ...plan, metrics: plan.metrics.map(metric => ({ ...metric, metric: summaryMetricId(metric.metric) })) };
  const result = plan ? execute(plan, db) : null;
  if (result?.presentation.executionRecipe) result.presentation.executionRecipe.question = message;
  return result;
}

export const COMPOSITE_METRIC_CATALOG = Object.freeze(METRICS.map((metric) => Object.freeze({ ...metric })));

export function executeStoredCompositePlan(raw: Record<string, unknown>, db: Database.Database, role: AppRole): SemanticCalculationResult | null {
  const plan = validatePlan(raw, role);
  return plan ? execute(plan, db) : null;
}
