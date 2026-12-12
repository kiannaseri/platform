import type Database from "better-sqlite3";
import type { AiProvider } from "../ai/provider";
import type { AnalyticsWidget, ChartWidget, TableWidget } from "./presentation";
import { calculationTimeScope } from "./calculationScope";
import { calculationFilterScope, explicitChannelFilters, parseCalculationFilters, type CalculationFilter } from "./calculationFilters";
import { canReadPnl } from "../security/analyticsAccess";
import type { AppRole } from "../security/authorization";
import { isOverallPnlQuestion, summaryMetricId } from "./pnlSummaryMetrics";
import {
  SEMANTIC_MEASURE_CATALOG,
  executeSemanticMeasure,
  type SemanticDimensionId,
  type SemanticPersonRole,
  type SemanticUnit,
  type SemanticCalculationResult,
  formatSemanticValue,
} from "./semanticMeasureAgent";

type FormulaOperation = "add" | "subtract" | "multiply" | "divide";
type FormulaDimension = SemanticDimensionId | null;
type FormulaRole = SemanticPersonRole | null;
type FormulaOutputUnit = SemanticUnit | "number";

interface MetricNode { type: "metric"; metricId: string }
interface ConstantNode { type: "constant"; value: number }
interface OperationNode { type: "operation"; operator: FormulaOperation; left: FormulaExpression; right: FormulaExpression }
type FormulaExpression = MetricNode | ConstantNode | OperationNode;

interface FormulaPlan {
  kind: "formula";
  title: string;
  expression: FormulaExpression;
  dimension: FormulaDimension;
  percentage: boolean;
  role: FormulaRole;
  year: number | null;
  filters: CalculationFilter[];
}

interface PlannerPayload {
  kind?: unknown;
  title?: unknown;
  expression?: unknown;
  operands?: unknown;
  operators?: unknown;
  dimension?: unknown;
  percentage?: unknown;
  role?: unknown;
  year?: unknown;
  filters?: unknown;
}

const VALID_OPERATIONS = new Set<FormulaOperation>(["add", "subtract", "multiply", "divide"]);
const VALID_DIMENSIONS = new Set<FormulaDimension>(["employee", "product", "center", "customer", "group", "period", null]);
const VALID_ROLES = new Set<FormulaRole>(["visitor", "cashier", "channel", null]);
const CATALOG_BY_ID = new Map(SEMANTIC_MEASURE_CATALOG.map((measure) => [measure.id, measure]));
const MAX_EXPRESSION_DEPTH = 8;
const MAX_EXPRESSION_NODES = 32;

export function shouldUseFormulaPlanner(message: string): boolean {
  const text = message.toLowerCase();
  return /(فرمول|محاسبه کن|حساب کن|حاصل|تقسیم|ضرب|منهای|تفریق|بعلاوه|به علاوه|کسر .* از|نسبت .* به|به ازای|درصد تغییر)/.test(text);
}

function parseJsonObject(content: string): PlannerPayload | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(content.slice(start, end + 1)) as PlannerPayload; }
  catch { return null; }
}

function validateExpression(raw: unknown, state: { nodes: number }, depth = 0): FormulaExpression | null {
  if (!raw || typeof raw !== "object" || depth > MAX_EXPRESSION_DEPTH) return null;
  state.nodes += 1;
  if (state.nodes > MAX_EXPRESSION_NODES) return null;
  const node = raw as Record<string, unknown>;
  if (node.type === "metric") {
    return typeof node.metricId === "string" && CATALOG_BY_ID.has(node.metricId)
      ? { type: "metric", metricId: node.metricId }
      : null;
  }
  if (node.type === "constant") {
    const value = Number(node.value);
    return Number.isFinite(value) && Math.abs(value) <= 1e12 ? { type: "constant", value } : null;
  }
  if (node.type === "operation" && typeof node.operator === "string" && VALID_OPERATIONS.has(node.operator as FormulaOperation)) {
    const left = validateExpression(node.left, state, depth + 1);
    const right = validateExpression(node.right, state, depth + 1);
    return left && right ? { type: "operation", operator: node.operator as FormulaOperation, left, right } : null;
  }
  return null;
}

function legacyExpression(payload: PlannerPayload): FormulaExpression | null {
  if (!Array.isArray(payload.operands) || payload.operands.length < 2 || payload.operands.length > 6) return null;
  if (!payload.operands.every((item): item is string => typeof item === "string" && CATALOG_BY_ID.has(item))) return null;
  if (!Array.isArray(payload.operators) || payload.operators.length !== payload.operands.length - 1) return null;
  if (!payload.operators.every((item): item is FormulaOperation => typeof item === "string" && VALID_OPERATIONS.has(item as FormulaOperation))) return null;
  let expression: FormulaExpression = { type: "metric", metricId: payload.operands[0] };
  for (let index = 0; index < payload.operators.length; index += 1) {
    expression = { type: "operation", operator: payload.operators[index], left: expression, right: { type: "metric", metricId: payload.operands[index + 1] } };
  }
  return expression;
}

function validatePlan(payload: PlannerPayload | null): FormulaPlan | null {
  if (!payload || payload.kind !== "formula") return null;
  const expression = payload.expression
    ? validateExpression(payload.expression, { nodes: 0 })
    : legacyExpression(payload);
  if (!expression) return null;
  const dimension = payload.dimension === undefined ? null : payload.dimension as FormulaDimension;
  const role = payload.role === undefined ? null : payload.role as FormulaRole;
  if (!VALID_DIMENSIONS.has(dimension) || !VALID_ROLES.has(role)) return null;
  const year = payload.year === null || payload.year === undefined ? null : Number(payload.year);
  if (year !== null && (!Number.isInteger(year) || year < 1300 || year > 1500)) return null;
  const filters = parseCalculationFilters(payload.filters);
  if (!filters) return null;
  return {
    kind: "formula",
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim().slice(0, 100) : "Measure سفارشی",
    expression,
    dimension,
    percentage: payload.percentage === true,
    role,
    year,
    filters,
  };
}

function plannerPrompt(message: string, role: AppRole): string {
  const catalog = SEMANTIC_MEASURE_CATALOG.filter(measure => canReadPnl(role) || !/^profit\.|^pnl\./.test(measure.id)).map((measure) => ({
    id: measure.id, label: measure.label, aliases: measure.aliases, unit: measure.unit,
    source: measure.source, definition: measure.description,
  }));
  return [
    "You are a formula planner for a Persian management dashboard.",
    "Return one JSON object only. Never return SQL, data values, prose, markdown, or column names.",
    "Map the requested formula to a nested expression tree made only from approved metric IDs and numeric constants.",
    "Tree nesting represents parentheses and exact operation order.",
    "Return {kind:unsupported} if any required metric is absent from the approved catalog.",
    "Schema example:",
    JSON.stringify({
      kind: "formula", title: "عنوان فارسی",
      expression: { type: "operation", operator: "divide", left: { type: "operation", operator: "add", left: { type: "metric", metricId: "approved.id" }, right: { type: "constant", value: 10 } }, right: { type: "metric", metricId: "approved.id" } },
      dimension: null, percentage: false, role: null, year: null,
    }),
    "Allowed node types: metric, constant, operation. Allowed operations: add, subtract, multiply, divide.",
    "Use percentage=true only when the final numeric ratio must be multiplied by 100.",
    "dimension must be employee, product, center, customer, group, period, or null.",
    "role must be visitor, cashier, channel, or null. year is a Jalali integer or null.",
    "filters:[{field:'center|employee|customer|product|group',value:string}] apply to EVERY metric before aggregation. Preserve all named entities; never ignore an unsupported source filter.",
    "Approved metrics:", JSON.stringify(catalog), "User request:", message,
  ].join("\n");
}

function metricIds(expression: FormulaExpression, result = new Set<string>()): Set<string> {
  if (expression.type === "metric") result.add(expression.metricId);
  else if (expression.type === "operation") { metricIds(expression.left, result); metricIds(expression.right, result); }
  return result;
}

function expressionLabel(expression: FormulaExpression): string {
  if (expression.type === "metric") return CATALOG_BY_ID.get(expression.metricId)?.label ?? expression.metricId;
  if (expression.type === "constant") return String(expression.value);
  const symbol = expression.operator === "add" ? "+" : expression.operator === "subtract" ? "−" : expression.operator === "multiply" ? "×" : "÷";
  return `(${expressionLabel(expression.left)} ${symbol} ${expressionLabel(expression.right)})`;
}

interface TypedValue { value: number; unit: FormulaOutputUnit }

function combineUnit(operator: FormulaOperation, left: FormulaOutputUnit, right: FormulaOutputUnit): FormulaOutputUnit | null {
  if (operator === "add" || operator === "subtract") {
    if (left === right) return left;
    if (left === "number") return right;
    if (right === "number") return left;
    return null;
  }
  if (operator === "multiply") {
    if (left === "number") return right;
    if (right === "number") return left;
    return null;
  }
  if (right === "number") return left;
  if (left === right) return "number";
  if (right === "count") return left;
  return "number";
}

function evaluate(expression: FormulaExpression, values: ReadonlyMap<string, number>): TypedValue | null {
  if (expression.type === "constant") return { value: expression.value, unit: "number" };
  if (expression.type === "metric") {
    const value = values.get(expression.metricId);
    const unit = CATALOG_BY_ID.get(expression.metricId)?.unit;
    return value === undefined || !unit ? null : { value, unit };
  }
  const left = evaluate(expression.left, values);
  const right = evaluate(expression.right, values);
  if (!left || !right || (expression.operator === "divide" && right.value === 0)) return null;
  const unit = combineUnit(expression.operator, left.unit, right.unit);
  if (!unit) return null;
  const value = expression.operator === "add" ? left.value + right.value
    : expression.operator === "subtract" ? left.value - right.value
      : expression.operator === "multiply" ? left.value * right.value
        : left.value / right.value;
  return Number.isFinite(value) ? { value, unit } : null;
}

function displayUnit(unit: FormulaOutputUnit, percentage: boolean): SemanticUnit {
  if (percentage) return "percent";
  return unit === "number" ? "count" : unit;
}

function executePlan(plan: FormulaPlan, message: string, db: Database.Database): SemanticCalculationResult | null {
  if (isOverallPnlQuestion(message)) {
    const remap = (expression: FormulaExpression): FormulaExpression => expression.type === "metric" ? { ...expression, metricId: summaryMetricId(expression.metricId) } : expression.type === "operation" ? { ...expression, left: remap(expression.left), right: remap(expression.right) } : expression;
    plan = { ...plan, expression: remap(plan.expression) };
  }
  const ids = [...metricIds(plan.expression)];
  if (!ids.length) return null;
  const filters = [...plan.filters];
  for (const required of explicitChannelFilters(message)) {
    if (filters.some(filter => filter.field === required.field && filter.value !== required.value)) return null;
    if (!filters.some(filter => filter.field === required.field && filter.value === required.value)) filters.push(required);
  }
  try { for (const id of ids) calculationFilterScope(CATALOG_BY_ID.get(id)!.source, filters); } catch { return null; }
  plan = { ...plan, filters };
  const queryMessage = `${message}${plan.year ? ` در سال ${plan.year}` : ""}`;
  const executed = ids.map((id) => executeSemanticMeasure(id, db, plan.dimension, queryMessage, plan.role, filters));
  if (executed.some((item) => !item)) return null;
  const available = executed as NonNullable<typeof executed[number]>[];
  const maps = new Map<string, Map<string, number>>();
  for (let index = 0; index < ids.length; index += 1) {
    maps.set(ids[index], new Map(available[index].rows.map((row) => [plan.dimension ? row.label : "__all__", row.value])));
  }
  let labels = plan.dimension ? [...(maps.get(ids[0])?.keys() ?? [])] : ["__all__"];
  if (plan.dimension) labels = labels.filter((label) => ids.every((id) => maps.get(id)?.has(label)));
  const calculated = labels.flatMap((label) => {
    const values = new Map(ids.map((id) => [id, maps.get(id)!.get(label)!]));
    const result = evaluate(plan.expression, values);
    if (!result) return [];
    return [{ label, value: result.value * (plan.percentage ? 100 : 1), unit: displayUnit(result.unit, plan.percentage) }];
  }).sort((a, b) => b.value - a.value).slice(0, 50);
  if (!calculated.length) return null;
  const unit = calculated[0].unit;
  const formula = expressionLabel(plan.expression) + (plan.percentage ? " × 100" : "");
  const widgets: AnalyticsWidget[] = [{ type: "kpi", metricId: "custom.formula", title: plan.dimension ? `برترین: ${calculated[0].label}` : plan.title, value: calculated[0].value, unit }];
  if (plan.dimension) widgets.push({
    type: "chart", chartType: plan.dimension === "period" ? "line" : "bar", title: plan.title,
    labels: calculated.map((row) => row.label),
    series: [{ metricId: "custom.formula", name: plan.title, values: calculated.map((row) => row.value), unit }],
  } satisfies ChartWidget);
  widgets.push({
    type: "table", title: `${plan.title} — جزئیات`,
    columns: plan.dimension
      ? [{ key: "label", label: "بُعد", unit: "text" }, { key: "value", label: plan.title, unit }]
      : [{ key: "value", label: plan.title, unit }],
    rows: calculated.map((row) => ({ label: plan.dimension ? row.label : null, value: row.value })),
  } satisfies TableWidget);
  const summary = plan.dimension
    ? calculated.slice(0, 5).map((row) => `${row.label}: ${formatSemanticValue(row.value, unit)}`).join("؛ ")
    : formatSemanticValue(calculated[0].value, unit);
  const generatedAt = new Date().toISOString();
  return {
    reply: `فرمول «${plan.title}» توسط Formula Planner طراحی و با موتور قطعی اجرا شد. ${summary}`,
    measures: ids,
    dimension: plan.dimension,
    presentation: {
      id: `formula-ast-${Date.now()}`, topic: ids.some((id) => id.startsWith("receivables.")) ? "receivables" : ids.some((id) => /^(profit|pnl)\./.test(id)) ? "pnl" : "sales",
      executionRecipe: { kind: "formula", question: message, plan: { ...plan } },
      appliedContext: { ...calculationTimeScope(queryMessage, db, available[0].definition.source).context, filters: [...(plan.role ? [plan.role] : []), ...filters.map(filter => `${filter.field}: ${filter.value}`)] },
      title: plan.title, summary, generatedAt, sourceLabel: "AI Formula Planner + موتور قطعی TeaShop", widgets,
      explainability: {
        method: "deterministic-metrics",
        evidence: [{ metricId: "custom.formula", label: plan.title, definition: "فرمول تو‌در‌تو ساخته‌شده فقط از Measureهای تاییدشده و ثابت‌های عددی.", formula, source: [...new Set(available.map((item) => `management.db / ${item.definition.source}`))].join(" + "), asOf: generatedAt }],
        caveats: ["مدل زبانی فقط درخت فرمول را برنامه‌ریزی کرده؛ همه اعداد توسط موتور قطعی محاسبه شده‌اند.", "اگر Grain یا بُعد بین Measureها مشترک نباشد، محاسبه رد می‌شود و مقدار کل روی گروه‌ها پخش نمی‌شود.", "تقسیم بر صفر و ترکیب واحدهای ناسازگار رد می‌شود."],
      },
    },
  };
}

export async function planAndExecuteFormula(message: string, db: Database.Database, provider: AiProvider, role: AppRole = "owner"): Promise<SemanticCalculationResult | null> {
  if (!shouldUseFormulaPlanner(message)) return null;
  const content = await provider.complete({
    messages: [
      { role: "system", content: "Return valid JSON only. Never calculate values and never output SQL." },
      { role: "user", content: plannerPrompt(message, role) },
    ],
    temperature: 0, maxTokens: 1800, responseFormat: "json_object",
  });
  const plan = validatePlan(parseJsonObject(content));
  if (plan && !canReadPnl(role) && [...metricIds(plan.expression)].some(id => /^profit\.|^pnl\./.test(id))) return null;
  return plan ? executePlan(plan, message, db) : null;
}

export function executeStoredFormulaPlan(raw: Record<string, unknown>, question: string, db: Database.Database, role: AppRole = "owner"): SemanticCalculationResult | null {
  const plan = validatePlan(raw);
  if (!plan || (!canReadPnl(role) && [...metricIds(plan.expression)].some(id => /^profit\.|^pnl\./.test(id)))) return null;
  return executePlan(plan, question, db);
}
