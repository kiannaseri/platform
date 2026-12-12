import type Database from "better-sqlite3";
import type { AnalyticsPresentation } from "./presentation";
import type { AppRole } from "../security/authorization";
import { canReadPnl, isPnlIntent } from "../security/analyticsAccess";
import { TSHOP_SOURCE_FILES } from "../scripts/buildTshopData";
import { builtinKpiDefinition } from "./builtinKpiDefinitions";
import { calculationTimeScope } from "./calculationScope";
import { compositeSourceScope } from "./aiCompositeAnalysisPlanner";
import { classifySalesPerson } from "./tshopManagement";
import { calculationFilterScope, explicitChannelFilters, parseCalculationFilters } from "./calculationFilters";
import { createPageReadView, parsePageContext } from "../ai/pageContext";

const SOURCES: Record<string, { file: string; sheet: string }> = {
  sales_lines: { file: TSHOP_SOURCE_FILES.sales, sheet: "گزارش فروش" }, targets: { file: TSHOP_SOURCE_FILES.sales, sheet: "شیت تارگت مربوطه" },
  receivables: { file: TSHOP_SOURCE_FILES.receivables, sheet: "" }, club_lines: { file: TSHOP_SOURCE_FILES.club, sheet: "" }, club_invoices: { file: TSHOP_SOURCE_FILES.club, sheet: "" },
  pnl_detail: { file: TSHOP_SOURCE_FILES.pnlDetail, sheet: "" }, pnl_summary: { file: TSHOP_SOURCE_FILES.pnlSummary, sheet: "" },
};

export interface TraceFilters { years?: number[]; months?: number[]; dateFrom?: string | null; dateTo?: string | null; fields?: Record<string, string | string[]> }
export interface KpiTraceRequest { title: string; path?: string; filters?: TraceFilters; presentation?: AnalyticsPresentation; question?: string; offset?: number }

export function kpiProvenance(db: Database.Database, role: AppRole, request: KpiTraceRequest) {
  if (!canReadPnl(role) && isPnlIntent(JSON.stringify(request))) throw new Error("برای این شاخص دسترسی کافی ندارید.");
  const p = request.presentation;
  if (p?.executionRecipe?.scope) {
    const scope = parsePageContext(p.executionRecipe.scope, role);
    if (!scope) throw new Error("فیلترهای ذخیره‌شده معتبر نیستند.");
    const view = createPageReadView(db, scope);
    try { return kpiProvenance(view, role, { ...request, presentation: { ...p, executionRecipe: { ...p.executionRecipe, scope: undefined } } }); }
    finally { view.close(); }
  }
  const rawSources = p?.explainability.evidence.map((evidence) => evidence.source).join(" ") ?? "";
  const title = request.title;
  const builtin = builtinKpiDefinition(request.path ?? "", title);
  const sourceTables = p ? Object.keys(SOURCES).filter((table) => new RegExp(`\\b${table}\\b`).test(rawSources))
    : builtin.tables;
  const safeTables = sourceTables.filter((table) => canReadPnl(role) || !table.startsWith("pnl"));
  const recipe = p?.executionRecipe;
  const plan = recipe?.plan ?? {};
  const clausesByTable: string[] = [];
  const sources = safeTables.map((table) => {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name);
    const clauses: string[] = []; const params: Record<string, string | number> = {};
    const add = (column: string, values: Array<string | number>, operator = "IN") => {
      if (!columns.includes(column) || !values.length) return;
      const keys = values.slice(0, 100).map((value) => { const key = `p${Object.keys(params).length}`; params[key] = value; return `@${key}`; });
      clauses.push(`${column} ${operator} (${keys.join(",")})`);
    };
    let years = request.filters?.years ?? []; let months = request.filters?.months ?? [];
    if (recipe && ["semantic", "formula"].includes(recipe.kind) && ["sales_lines", "pnl_detail", "receivables"].includes(table)) {
      const scope = calculationTimeScope(`${request.question ?? recipe.question}${plan.year ? ` در سال ${plan.year}` : ""}`, db, table as "sales_lines" | "pnl_detail" | "receivables");
      clauses.push(...scope.clauses); Object.assign(params, scope.params);
      const text = request.question ?? recipe.question;
      const role = plan.role ?? (/ویزیتور|بازاریاب/.test(text) ? "visitor" : /صندوق/.test(text) ? "cashier" : null);
      if (role === "visitor" || role === "cashier" || role === "channel") {
        if (table === "pnl_detail") add("person_role", [role]);
        if (table === "sales_lines" && columns.includes("employee")) {
          const employees = (db.prepare("SELECT DISTINCT employee FROM sales_lines").all() as Array<{ employee: string | null }>).map((row) => row.employee).filter((employee): employee is string => typeof employee === "string" && classifySalesPerson(employee) === role);
          if (employees.length) add("employee", employees); else clauses.push("1=0");
        }
      }
    }
    if (recipe?.kind === "composite") { const scope = compositeSourceScope(plan, db, role, table); clauses.push(scope.clause); Object.assign(params, scope.params); }
    if (recipe?.kind === "formula") {
      const filters = parseCalculationFilters(plan.filters) ?? [];
      const scope = calculationFilterScope(table, filters.length ? filters : explicitChannelFilters(recipe.question));
      clauses.push(...scope.clauses); Object.assign(params, scope.params);
    }
    if (recipe && plan.year != null) years = [Number(plan.year)];
    if (recipe && plan.month != null) months = [Number(plan.month)];
    if (plan.relativePeriod) {
      const latest = db.prepare(`SELECT year_jalali AS year,month_num AS month FROM ${table} ORDER BY year_jalali DESC,month_num DESC LIMIT 1`).get() as { year: number; month: number } | undefined;
      if (latest) {
        years = [plan.relativePeriod === "previous" && latest.month === 1 ? latest.year - 1 : latest.year];
        months = [plan.relativePeriod === "previous" ? latest.month === 1 ? 12 : latest.month - 1 : latest.month];
      }
    }
    add("year_jalali", years.filter(Number.isInteger)); add("month_num", months.filter((value) => Number.isInteger(value) && value >= 1 && value <= 12));
    const employeeColumn = table === "pnl_detail" ? "person" : table === "receivables" ? "visitor" : table === "club_lines" ? "cashier" : "employee";
    const groupColumn = table === "receivables" ? "customer_group" : "product_group";
    const mapping: Record<string, string> = { center: "center", centers: "center", employee: employeeColumn, employees: employeeColumn, cashier: "cashier", group: groupColumn, groups: groupColumn, product: "product_name", customer: "customer_name", invoiceType: "invoice_type", invoiceKind: "invoice_kind", settlement: "settlement_method", types: "target_type", entities: "entity" };
    for (const [field, value] of Object.entries(request.filters?.fields ?? {})) if (mapping[field]) add(mapping[field], Array.isArray(value) ? value : [value]);
    for (const filter of (p?.queryContext?.filters ?? [])) {
      const column = filter.dimension === "year" ? "year_jalali" : filter.dimension === "month" ? "month_num" : mapping[filter.dimension];
      if (column) add(column, [filter.value], filter.mode === "exclude" ? "NOT IN" : "IN");
    }
    if (Array.isArray(plan.filters)) for (const raw of plan.filters) {
      const filter = raw as { field?: string; operator?: string; value?: string };
      const column = mapping[filter.field ?? ""];
      if (column && typeof filter.value === "string" && columns.includes(column)) {
        const key = `p${Object.keys(params).length}`; params[key] = filter.operator === "contains" ? `%${filter.value}%` : filter.value;
        clauses.push(`${column} ${filter.operator === "contains" ? "LIKE" : "="} @${key}`);
      }
    }
    if (table === "pnl_summary" && !p) {
      const latest = db.prepare(`SELECT MAX(month_seq) AS seq FROM pnl_summary ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}`).get(params) as { seq: number | null };
      if (latest.seq !== null) { params.latestSeq = latest.seq; clauses.push("month_seq=@latestSeq"); }
      if (/هزینه/.test(title)) { clauses.push("category='هزینه'"); }
      else if (/حقوق|پاداش/.test(title)) clauses.push("(item LIKE '%حقوق%' OR item LIKE '%پاداش%')");
      else if (!/حاشیه/.test(title)) { const key = /فروش ناخالص/.test(title) ? "gross_sales" : /فروش خالص/.test(title) ? "net_sales" : /بهای تمام/.test(title) ? "cogs" : /ناخالص/.test(title) ? "gross_profit" : "net_profit"; params.itemKey = key; clauses.push("item_key=@itemKey"); }
    }
    if (!p && table === "sales_lines") {
      if (request.path === "/ecommerce") clauses.push("center='e-commerce'");
      if (request.path === "/customers-horeca" || /وابستگی.*هورکا/.test(title)) clauses.push("center='هورکا'");
      if (/وابستگی.*ریتیل/.test(title)) clauses.push("center='ریتیل'");
    }
    for (const [field, op] of [["dateFrom", ">="], ["dateTo", "<="]] as const) {
      const value = request.filters?.[field];
      if (value && columns.includes("invoice_date_jalali")) { params[field] = value; clauses.push(`invoice_date_jalali ${op} @${field}`); }
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    clausesByTable.push(...clauses, ...Object.entries(params).map(([key, value]) => `${key}=${value}`));
    const count = (db.prepare(`SELECT COUNT(*) AS value FROM ${table} ${where}`).get(params) as { value: number }).value;
    const offset = Math.max(0, Math.min(1_000_000, Math.floor(request.offset ?? 0)));
    const rows = db.prepare(`SELECT rowid AS record_id,${columns.filter((column) => !["mobile", "birth_date_jalali"].includes(column)).join(",")} FROM ${table} ${where} ORDER BY rowid LIMIT 50 OFFSET ${offset}`).all(params) as Array<Record<string, string | number | null>>;
    const hasLineage = Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='record_provenance'").get());
    const lookup = hasLineage ? db.prepare("SELECT file_name AS file,sheet_name AS sheet,source_row AS sourceRow FROM record_provenance WHERE table_name=? AND record_id=?") : null;
    const tracedRows = rows.map((row) => ({ ...row, ...(lookup?.get(table, row.record_id) as Record<string, string | number | null> ?? {}) }));
    return { table, ...SOURCES[table], count, offset, rows: tracedRows, lineageAvailable: hasLineage && tracedRows.every((row) => typeof row.sourceRow === "number" && Boolean(row.sheet)) };
  });
  const formula = p?.explainability.evidence.map((item) => `${item.label}: ${item.formula}`) ?? [builtin.formula];
  return { title, formula, period: p?.appliedContext?.period ?? (request.filters?.years?.length ? `${request.filters.years.join("، ")} / ${request.filters.months?.join("، ") || "همه ماه‌ها"}` : "کل تاریخچه؛ شاخص‌های آخرین ماه به دوره آخر محدود می‌شوند"), filters: p?.appliedContext?.filters ?? clausesByTable, sources,
    caveats: [...(p?.explainability.caveats ?? []), "حداکثر ۵۰ ردیف از هر منبع نمایش داده می‌شود؛ تعداد کل جدا ثبت شده است.", ...(!sources.length ? ["ردیابی رکورد برای این نوع شاخص تعریف نشده است؛ منبع نامرتبط نمایش داده نمی‌شود."] : []), ...(sources.some((source) => !source.lineageAvailable) ? ["برای ثبت شماره ردیف و نام دقیق شیت در داده‌های قدیمی، فایل مرجع را دوباره بارگذاری کنید."] : []), ...(builtin.baseRows || recipe?.kind === "formula" || recipe?.kind === "composite" ? ["ردیف‌ها نمونه منابع پایه محاسبه هستند؛ تجمیع مشتری/فاکتور و شروط نهایی طبق فرمول بالا اعمال می‌شوند."] : [])] };
}
