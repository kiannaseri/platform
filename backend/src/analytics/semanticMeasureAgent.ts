import type Database from "better-sqlite3";
import type { AnalyticsPresentation, AnalyticsWidget, ChartWidget, KpiWidget, TableWidget } from "./presentation";
import { classifySalesPerson } from "./tshopManagement";
import { tryBuildDomainSemanticAnalysis } from "./domainSemanticAgent";
import { calculationTimeScope } from "./calculationScope";
import { calculationFilterScope, type CalculationFilter } from "./calculationFilters";
import { PNL_SUMMARY_METRICS } from "./pnlSummaryMetrics";

export type SemanticUnit = "rial" | "percent" | "count";
type Unit = SemanticUnit;
type SourceId = "sales_lines" | "pnl_detail" | "pnl_summary" | "receivables";
export type SemanticDimensionId = "period" | "center" | "employee" | "product" | "customer" | "group";
type DimensionId = SemanticDimensionId;
export type SemanticPersonRole = "visitor" | "cashier" | "channel";
type PersonRole = SemanticPersonRole;

export function formatSemanticValue(value: number, unit: SemanticUnit): string {
  return value.toLocaleString("fa-IR", {
    useGrouping: true,
    minimumFractionDigits: 0,
    maximumFractionDigits: unit === "percent" ? 2 : 0,
  });
}

interface MeasureDefinition {
  id: string;
  label: string;
  source: SourceId;
  unit: Unit;
  expression: string;
  formula: string;
  description: string;
  aliases: string[];
  priority: number;
}

interface QueryRow {
  label: string;
  value: number;
}

export interface SemanticCalculationResult {
  reply: string;
  presentation: AnalyticsPresentation;
  measures: string[];
  dimension: DimensionId | null;
}

const MEASURES: MeasureDefinition[] = [
  ...PNL_SUMMARY_METRICS.map(metric => ({ ...metric, source: "pnl_summary" as const, description: "صورت سود و زیان کلی؛ مستقل از دفتر تخصیص سود تفصیلی", aliases: [] as string[], priority: 0 })),
  {
    id: "profit.net_margin",
    label: "حاشیه سود خالص",
    source: "pnl_detail",
    unit: "percent",
    expression: "CASE WHEN SUM(net_sales) = 0 THEN NULL ELSE SUM(net_profit) * 100.0 / SUM(net_sales) END",
    formula: "SUM(net_profit) ÷ SUM(net_sales) × 100",
    description: "نسبت سود خالص تجمیعی به فروش خالص؛ از میانگین‌گیری درصد ردیف‌ها استفاده نمی‌شود.",
    aliases: ["حاشیه سود خالص", "حاشیه سود", "نرخ سود", "درصد سود"],
    priority: 100,
  },
  {
    id: "profit.gross_margin",
    label: "حاشیه سود ناخالص",
    source: "pnl_detail",
    unit: "percent",
    expression: "CASE WHEN SUM(net_sales) = 0 THEN NULL ELSE SUM(gross_profit) * 100.0 / SUM(net_sales) END",
    formula: "SUM(gross_profit) ÷ SUM(net_sales) × 100",
    description: "نسبت سود ناخالص تجمیعی به فروش خالص.",
    aliases: ["حاشیه سود ناخالص", "نرخ سود ناخالص"],
    priority: 110,
  },
  {
    id: "profit.net_profit",
    label: "سود خالص",
    source: "pnl_detail",
    unit: "rial",
    expression: "SUM(net_profit)",
    formula: "SUM(net_profit)",
    description: "جمع سود خالص ردیف‌های سود و زیان تفصیلی.",
    aliases: ["سود خالص", "سود ویژه", "پرسود", "سودده"],
    priority: 80,
  },
  {
    id: "profit.gross_profit",
    label: "سود ناخالص",
    source: "pnl_detail",
    unit: "rial",
    expression: "SUM(gross_profit)",
    formula: "SUM(gross_profit)",
    description: "جمع سود ناخالص ردیف‌های سود و زیان تفصیلی.",
    aliases: ["سود ناخالص", "سود ناویژه"],
    priority: 85,
  },
  {
    id: "profit.net_sales",
    label: "فروش خالص سودآوری",
    source: "pnl_detail",
    unit: "rial",
    expression: "SUM(net_sales)",
    formula: "SUM(net_sales)",
    description: "جمع فروش خالص در داده سودآوری تفصیلی.",
    aliases: ["فروش خالص", "درآمد خالص"],
    priority: 40,
  },
  {
    id: "profit.invoice_count",
    label: "تعداد فاکتور سودآوری",
    source: "pnl_detail",
    unit: "count",
    expression: "COUNT(DISTINCT invoice_no)",
    formula: "COUNT(DISTINCT invoice_no)",
    description: "تعداد فاکتور یکتا در همان منبعی که سود خالص از آن محاسبه می‌شود.",
    aliases: ["تعداد فاکتور سودآوری", "تعداد فاکتور"],
    priority: 75,
  },
  {
    id: "sales.net_amount",
    label: "فروش ریالی",
    source: "sales_lines",
    unit: "rial",
    expression: "SUM(net_amount)",
    formula: "SUM(net_amount)",
    description: "جمع مبلغ خالص فروش.",
    aliases: ["فروش ریالی", "مبلغ فروش", "فروش"],
    priority: 20,
  },
  {
    id: "sales.quantity",
    label: "فروش تعدادی",
    source: "sales_lines",
    unit: "count",
    expression: "SUM(qty)",
    formula: "SUM(qty)",
    description: "جمع تعداد خالص فروش.",
    aliases: ["فروش تعدادی", "تعداد فروش", "تعداد کالا"],
    priority: 60,
  },
  {
    id: "sales.invoice_count",
    label: "تعداد فاکتور",
    source: "sales_lines",
    unit: "count",
    expression: "COUNT(DISTINCT invoice_key)",
    formula: "COUNT(DISTINCT invoice_key)",
    description: "تعداد یکتای فاکتور.",
    aliases: ["تعداد فاکتور", "فاکتورها"],
    priority: 70,
  },
  {
    id: "sales.aov",
    label: "میانگین ارزش فاکتور",
    source: "sales_lines",
    unit: "rial",
    expression: "CASE WHEN COUNT(DISTINCT invoice_key) = 0 THEN NULL ELSE SUM(net_amount) * 1.0 / COUNT(DISTINCT invoice_key) END",
    formula: "SUM(net_amount) ÷ COUNT(DISTINCT invoice_key)",
    description: "فروش خالص تقسیم بر تعداد فاکتور یکتا؛ یک Measure مشتق‌شده از دو Measure پایه.",
    aliases: ["میانگین ارزش فاکتور", "ارزش متوسط فاکتور", "میانگین فاکتور", "aov"],
    priority: 100,
  },
  {
    id: "receivables.unpaid",
    label: "مانده مطالبات",
    source: "receivables",
    unit: "rial",
    expression: "SUM(amount_unpaid)",
    formula: "SUM(amount_unpaid)",
    description: "جمع مانده پرداخت‌نشده.",
    aliases: ["مانده مطالبات", "مطالبات باز", "پرداخت نشده"],
    priority: 80,
  },
  {
    id: "receivables.collection_rate",
    label: "نرخ وصول مطالبات",
    source: "receivables",
    unit: "percent",
    expression: "CASE WHEN SUM(invoice_net_amount) = 0 THEN NULL ELSE SUM(amount_paid) * 100.0 / SUM(invoice_net_amount) END",
    formula: "SUM(amount_paid) ÷ SUM(invoice_net_amount) × 100",
    description: "مبلغ وصول‌شده تقسیم بر مبلغ خالص فاکتورها.",
    aliases: ["نرخ وصول", "درصد وصول", "وصول مطالبات"],
    priority: 100,
  },
  {
    id: "receivables.dso",
    label: "DSO وزنی",
    source: "receivables",
    unit: "count",
    expression: "CASE WHEN SUM(amount_unpaid) = 0 THEN NULL ELSE SUM(debt_age_days * amount_unpaid) * 1.0 / SUM(amount_unpaid) END",
    formula: "SUM(debt_age_days × amount_unpaid) ÷ SUM(amount_unpaid)",
    description: "میانگین وزنی سن بدهی بر اساس مانده پرداخت‌نشده.",
    aliases: ["dso", "میانگین وزنی سن بدهی", "روز وصول"],
    priority: 100,
  },
];

const DIMENSIONS: Record<SourceId, Partial<Record<DimensionId, string>>> = {
  pnl_summary: { period: "CAST(year_jalali AS TEXT) || '/' || printf('%02d', month_num)" },
  sales_lines: {
    period: "CAST(year_jalali AS TEXT) || '/' || printf('%02d', month_num)",
    center: "center", employee: "employee", product: "product_name", customer: "customer_name", group: "product_group",
  },
  pnl_detail: {
    period: "CAST(year_jalali AS TEXT) || '/' || printf('%02d', month_num)",
    center: "center", employee: "person", product: "product_name", customer: "customer_name",
  },
  receivables: {
    period: "CAST(year_jalali AS TEXT) || '/' || printf('%02d', month_num)",
    employee: "visitor", customer: "customer_name", group: "customer_group",
  },
};

const DIMENSION_TOKENS: Array<{ id: DimensionId; terms: string[] }> = [
  { id: "employee", terms: ["کارمند فروش", "فروشنده", "ویزیتور", "بازاریاب", "صندوق دار", "صندوقدار", "پرسنل"] },
  { id: "center", terms: ["مرکز فروش", "شعبه", "شعب", "فروشگاه", "کانال فروش"] },
  { id: "product", terms: ["محصول", "کالا"] },
  { id: "customer", terms: ["مشتری"] },
  { id: "group", terms: ["گروه کالا", "گروه محصول", "گروه مشتری"] },
  { id: "period", terms: ["ماه", "روند", "دوره", "سال"] },
];

function normalize(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim().toLowerCase();
}

function detectMeasures(message: string): MeasureDefinition[] {
  const text = normalize(message);
  let matched = MEASURES.filter((measure) => measure.aliases.some((alias) => text.includes(normalize(alias))))
    .sort((a, b) => b.priority - a.priority);
  const profitContext = /سود|حاشیه/.test(text);
  const salesComparison = profitContext && /فروش|درآمد/.test(text);
  if (!profitContext) matched = matched.filter((item) => item.id !== "profit.invoice_count");
  if (profitContext && text.includes("تعداد فاکتور")) {
    matched = matched.filter((item) => item.id !== "sales.invoice_count");
    matched.push(MEASURES.find((item) => item.id === "profit.invoice_count")!);
  }
  if (profitContext && !matched.some((item) => item.id.startsWith("profit."))) {
    matched.push(MEASURES.find((item) => item.id === "profit.net_profit")!);
  }
  if (salesComparison && /نسبت|مقایسه|با میزان/.test(text)) {
    matched = [
      MEASURES.find((item) => item.id === "profit.net_margin")!,
      MEASURES.find((item) => item.id === "profit.net_profit")!,
      MEASURES.find((item) => item.id === "profit.net_sales")!,
      ...matched.filter((item) => item.id !== "sales.net_amount"),
    ];
  }
  const selected: MeasureDefinition[] = [];
  for (const measure of matched) {
    const conflicts = selected.some((item) =>
      item.id === measure.id ||
      (item.id === "profit.net_margin" && measure.id === "sales.net_amount" && !text.includes("فروش ریالی")) ||
      (item.id.startsWith("profit.") && measure.id === "sales.net_amount" && !text.includes("فروش ریالی"))
    );
    if (!conflicts) selected.push(measure);
  }
  return selected.slice(0, 6);
}

function detectDimensions(message: string): DimensionId[] {
  const text = normalize(message);
  return DIMENSION_TOKENS
    .map((dimension) => ({
      id: dimension.id,
      score: Math.max(0, ...dimension.terms
        .filter((term) => text.includes(normalize(term)))
        .map((term) => normalize(term).length)),
    }))
    .filter((dimension) => dimension.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((dimension) => dimension.id);
}

function detectRole(message: string): PersonRole | null {
  const text = normalize(message);
  if (/ویزیتور|بازاریاب|هورکا/.test(text)) return "visitor";
  if (/صندوق ?دار/.test(text)) return "cashier";
  if (/ایکامرس|ای ?کامرس|کال ?سنتر|ریتیل|کانال/.test(text)) return "channel";
  return null;
}

function queryMeasure(
  db: Database.Database,
  measure: MeasureDefinition,
  dimension: DimensionId | null,
  message: string,
  role: PersonRole | null,
  filters: readonly CalculationFilter[] = [],
): QueryRow[] {
  const dimensionExpression = dimension ? DIMENSIONS[measure.source][dimension] : null;
  const text = normalize(message);
  const ascending = /(کمترین|ضعیف|بدترین|پایین ?ترین)/i.test(text);
  const requestedLimit = Number(text.match(/(?:برتر|اول|بالا|پایین)\s*(\d{1,2})/)?.[1] ?? 0);
  const limit = Math.min(30, Math.max(1, requestedLimit || (dimension ? 10 : 1)));
  const year = text.match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  const timeScope = calculationTimeScope(message, db, measure.source);
  const filterScope = calculationFilterScope(measure.source, filters);
  const clauses: string[] = [...timeScope.clauses, ...filterScope.clauses];
  const params: Record<string, string | number> = { ...timeScope.params, ...filterScope.params };
  if (measure.source === "pnl_detail" && role) {
    clauses.push("person_role = @personRole");
    params.personRole = role;
  } else if (measure.source === "pnl_detail" && dimension === "employee") {
    clauses.push("person_role <> 'other'");
  }
  if (measure.source === "sales_lines" && role) {
    const employees = (db.prepare("SELECT DISTINCT employee FROM sales_lines WHERE TRIM(COALESCE(employee,'')) <> ''").all() as Array<{ employee: string }>)
      .map((row) => row.employee)
      .filter((employee) => classifySalesPerson(employee) === role);
    if (!employees.length) return [];
    const placeholders = employees.map((employee, index) => {
      const key = `roleEmployee${index}`;
      params[key] = employee;
      return `@${key}`;
    });
    clauses.push(`employee IN (${placeholders.join(",")})`);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  if (!dimensionExpression) {
    const row = db.prepare(`SELECT ${measure.expression} AS value FROM ${measure.source}${where}`).get(params) as { value: number | null };
    return row?.value == null ? [] : [{ label: measure.label, value: Number(row.value) }];
  }
  const rows = db.prepare(`
    SELECT ${dimensionExpression} AS label, ${measure.expression} AS value
    FROM ${measure.source}${where}
    GROUP BY ${dimensionExpression}
    HAVING value IS NOT NULL
    ORDER BY value ${ascending ? "ASC" : "DESC"}
    LIMIT ${limit}
  `).all(params) as Array<{ label: string | null; value: number | null }>;
  return rows.filter((row) => String(row.label ?? "").trim()).map((row) => ({ label: String(row.label), value: Number(row.value ?? 0) }));
}

function evidence(measure: MeasureDefinition, generatedAt: string) {
  return {
    metricId: measure.id,
    label: measure.label,
    definition: measure.description,
    formula: measure.formula,
    source: `management.db / ${measure.source}`,
    asOf: generatedAt,
  };
}

function roleLabel(role: PersonRole): string {
  if (role === "visitor") return "ویزیتور";
  if (role === "cashier") return "صندوق‌دار";
  return "نیروی کانال فروش";
}

function listPeople(message: string, db: Database.Database, role: PersonRole, generatedAt: string): SemanticCalculationResult | null {
  const year = normalize(message).match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  const where = year ? "person_role = @role AND year_jalali = @year" : "person_role = @role";
  const params = year ? { role, year: Number(year) } : { role };
  const rows = db.prepare(`
    SELECT person, GROUP_CONCAT(DISTINCT center) AS centers, COUNT(DISTINCT invoice_no) AS invoices
    FROM pnl_detail
    WHERE ${where}
    GROUP BY person
    ORDER BY person COLLATE NOCASE
  `).all(params) as Array<{ person: string; centers: string | null; invoices: number }>;
  if (!rows.length) return null;
  const label = roleLabel(role);
  const summary = `${rows.length.toLocaleString("fa-IR")} ${label} شناسایی شد: ${rows.map((row) => row.person).join("، ")}.`;
  const table: TableWidget = {
    type: "table",
    title: `فهرست ${label}ها`,
    columns: [
      { key: "rank", label: "ردیف", unit: "count" },
      { key: "person", label: "نام", unit: "text" },
      { key: "centers", label: "مرکزهای ثبت‌شده", unit: "text" },
      { key: "invoices", label: "تعداد فاکتور", unit: "count" },
    ],
    rows: rows.map((row, index) => ({
      rank: index + 1,
      person: row.person,
      centers: row.centers ?? "—",
      invoices: row.invoices,
    })),
  };
  return {
    reply: summary,
    measures: [],
    dimension: "employee",
    presentation: {
      id: `semantic-people-${Date.now()}`,
      topic: "sales",
      title: `${label}های TeaShop`,
      summary,
      generatedAt,
      sourceLabel: "داده قطعی سودآوری TeaShop",
      widgets: [table],
      explainability: {
        method: "deterministic-metrics",
        evidence: [{
          metricId: "people.role",
          label: `فهرست ${label}ها`,
          definition: "افراد یکتا بر اساس طبقه‌بندی نقش تأییدشده TeaShop.",
          formula: "DISTINCT(person) WHERE person_role = role",
          source: "management.db / pnl_detail",
          asOf: generatedAt,
        }],
        caveats: ["هورکا در این درخواست به نقش ویزیتور نگاشت می‌شود، نه به نام مرکز فروش."],
      },
    },
  };
}

interface MatrixRow {
  person: string;
  product: string;
  sales: number;
  profit: number;
  margin: number;
}

interface RankedMatrixRow extends MatrixRow {
  [key: string]: string | number;
  personTotalProfit: number;
}

function requestedPeopleLimit(message: string): number | null {
  const text = normalize(message);
  const match = text.match(/(?:^|\s)(\d{1,2}|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)\s*(?:تا|نفر|مورد)?\s*(?:از\s+)?(?:ویزیتور|بازاریاب|کارمند|پرسنل)/);
  if (!match) return null;
  const words: Record<string, number> = { یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10 };
  const parsed = words[match[1]] ?? Number(match[1]);
  return Number.isInteger(parsed) ? Math.max(1, Math.min(parsed, 50)) : null;
}

function buildProductEmployeeAnalysis(
  message: string,
  db: Database.Database,
  role: PersonRole | null,
  generatedAt: string,
): SemanticCalculationResult | null {
  const year = normalize(message).match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  const timeScope = calculationTimeScope(message, db, "pnl_detail");
  const clauses: string[] = [...timeScope.clauses];
  const params: Record<string, string | number> = { ...timeScope.params };
  if (role) {
    clauses.push("person_role = @role");
    params.role = role;
  } else {
    clauses.push("person_role <> 'other'");
  }
  const rows = db.prepare(`
    SELECT person, product_name AS product, SUM(net_sales) AS sales, SUM(net_profit) AS profit,
      CASE WHEN SUM(net_sales) = 0 THEN NULL ELSE SUM(net_profit) * 100.0 / SUM(net_sales) END AS margin
    FROM pnl_detail
    WHERE ${clauses.join(" AND ")}
    GROUP BY person, product_name
    HAVING sales <> 0 AND margin IS NOT NULL
    ORDER BY profit DESC
  `).all(params) as Array<MatrixRow>;
  const clean = rows
    .filter((row) => row.person?.trim() && row.product?.trim())
    .map((row) => ({ ...row, sales: Number(row.sales), profit: Number(row.profit), margin: Number(row.margin) }));
  if (!clean.length) return null;

  const bestByPerson = new Map<string, MatrixRow>();
  const totalProfitByPerson = new Map<string, number>();
  for (const row of clean) {
    totalProfitByPerson.set(row.person, (totalProfitByPerson.get(row.person) ?? 0) + row.profit);
    const current = bestByPerson.get(row.person);
    if (!current || row.profit > current.profit) bestByPerson.set(row.person, row);
  }
  // Rank people by their complete profit, then attach the most profitable product
  // for each selected person. Ranking by the single best product incorrectly
  // promoted a person with one strong SKU over a more profitable visitor overall.
  const rankedPeople: RankedMatrixRow[] = [...bestByPerson.values()]
    .map((row) => ({ ...row, personTotalProfit: totalProfitByPerson.get(row.person) ?? 0 }))
    .sort((a, b) => b.personTotalProfit - a.personTotalProfit);
  const limit = requestedPeopleLimit(message);
  const best = limit ? rankedPeople.slice(0, limit) : rankedPeople;
  const selectedPeople = new Set(best.map((row) => row.person));
  const topPairs: RankedMatrixRow[] = clean.filter((row) => selectedPeople.has(row.person))
    .map((row) => ({ ...row, personTotalProfit: totalProfitByPerson.get(row.person) ?? 0 }))
    .slice(0, 30);
  const table: TableWidget = {
    type: "table",
    title: "فروش، سود و حاشیه سود به تفکیک بازاریاب و محصول",
    columns: [
      { key: "person", label: "بازاریاب", unit: "text" },
      { key: "product", label: "محصول", unit: "text" },
      { key: "sales", label: "فروش خالص", unit: "rial" },
      { key: "personTotalProfit", label: "مجموع سود بازاریاب", unit: "rial" },
      { key: "profit", label: "سود خالص", unit: "rial" },
      { key: "margin", label: "حاشیه سود", unit: "percent" },
    ],
    rows: topPairs,
  };
  const chart: ChartWidget = {
    type: "chart",
    chartType: "bar",
    title: "پرسودترین محصول هر بازاریاب",
    labels: best.map((row) => `${row.person} — ${row.product}`),
    series: [
      { metricId: "profit.net_profit", name: "مجموع سود بازاریاب", values: best.map((row) => row.personTotalProfit), unit: "rial" },
      { metricId: "profit.net_profit", name: "سود پرسودترین محصول", values: best.map((row) => row.profit), unit: "rial" },
    ],
  };
  const marginChart: ChartWidget = {
    type: "chart",
    chartType: "bar",
    title: "نسبت سود به فروش در زوج‌های برتر بازاریاب و محصول",
    labels: topPairs.slice(0, 12).map((row) => `${row.person} — ${row.product}`),
    series: [{ metricId: "profit.net_margin", name: "حاشیه سود", values: topPairs.slice(0, 12).map((row) => row.margin), unit: "percent" }],
  };
  const summary = best.map((row) =>
    `${row.person} با مجموع سود ${row.personTotalProfit.toLocaleString("fa-IR", { maximumFractionDigits: 0 })} ریال؛ پرسودترین محصول «${row.product}» با ${row.profit.toLocaleString("fa-IR", { maximumFractionDigits: 0 })} ریال سود و حاشیه ${row.margin.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪`
  ).join("؛ ");
  const used = ["profit.net_sales", "profit.net_profit", "profit.net_margin"]
    .map((id) => MEASURES.find((measure) => measure.id === id)!);
  return {
    reply: `تحلیل دوبعدی بازاریاب × محصول انجام شد. پرسودترین محصول هر بازاریاب: ${summary}.`,
    measures: used.map((measure) => measure.id),
    dimension: "employee",
    presentation: {
      id: `semantic-matrix-${Date.now()}`,
      topic: "pnl",
      title: "تحلیل سودآوری بازاریاب و محصول",
      summary,
      generatedAt,
      sourceLabel: "موتور Measure قطعی TeaShop",
      appliedContext: { ...timeScope.context, filters: role ? [`نقش: ${roleLabel(role)}`] : [] },
      widgets: [chart, marginChart, table],
      explainability: {
        method: "deterministic-metrics",
        evidence: used.map((measure) => evidence(measure, generatedAt)),
        caveats: [
          "رتبه بازاریاب بر اساس مجموع سود خالص همه محصولات اوست؛ سپس پرسودترین محصول همان بازاریاب نمایش داده شده است.",
          "حاشیه سود از تقسیم مجموع سود بر مجموع فروش همان زوج بازاریاب و محصول محاسبه شده است.",
        ],
      },
    },
  };
}

function rankingTable(measure: MeasureDefinition, rows: QueryRow[], dimension: DimensionId): TableWidget {
  const label = DIMENSION_TOKENS.find((item) => item.id === dimension)?.terms[0] ?? dimension;
  return {
    type: "table",
    title: `رتبه‌بندی ${measure.label} به تفکیک ${label}`,
    columns: [
      { key: "rank", label: "رتبه", unit: "count" },
      { key: "label", label, unit: "text" },
      { key: "value", label: measure.label, unit: measure.unit },
    ],
    rows: rows.map((row, index) => ({ rank: index + 1, label: row.label, value: row.value })),
  };
}

function orderedFormulaMeasures(message: string, detected: MeasureDefinition[]): MeasureDefinition[] {
  const text = normalize(message);
  return detected
    .map((measure) => ({
      measure,
      index: Math.min(...measure.aliases.map((alias) => {
        const index = text.indexOf(normalize(alias));
        return index < 0 ? Number.MAX_SAFE_INTEGER : index;
      })),
    }))
    .filter((item) => item.index !== Number.MAX_SAFE_INTEGER)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.measure);
}

function formulaOperator(segment: string): "+" | "-" | "*" | "/" | null {
  if (/تقسیم بر|نسبت .* به/.test(segment)) return "/";
  if (/ضربدر|ضرب در/.test(segment)) return "*";
  if (/منهای|کم کن|تفریق/.test(segment)) return "-";
  if (/بعلاوه|به علاوه|جمع با/.test(segment)) return "+";
  return null;
}

function buildCompoundCalculation(
  message: string,
  db: Database.Database,
  detected: MeasureDefinition[],
  dimension: DimensionId | null,
  role: PersonRole | null,
  generatedAt: string,
): SemanticCalculationResult | null {
  const text = normalize(message);
  if (!/(فرمول|تقسیم بر|ضربدر|ضرب در|منهای|بعلاوه|به علاوه|نسبت .* به)/.test(text)) return null;
  const measures = orderedFormulaMeasures(message, detected);
  if (measures.length < 2) return null;
  if (dimension && measures.some((measure) => !DIMENSIONS[measure.source][dimension])) return null;

  const positions = measures.map((measure) => ({
    measure,
    index: Math.min(...measure.aliases.map((alias) => {
      const index = text.indexOf(normalize(alias));
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    })),
  }));
  const operators: Array<"+" | "-" | "*" | "/"> = [];
  for (let index = 0; index < positions.length - 1; index += 1) {
    const start = positions[index].index + Math.max(...positions[index].measure.aliases.map((alias) => normalize(alias).length));
    const end = positions[index + 1].index;
    const operator = formulaOperator(text.slice(start, end));
    if (!operator) return null;
    operators.push(operator);
  }

  const maps = measures.map((measure) => {
    const supportedDimension = dimension && DIMENSIONS[measure.source][dimension] ? dimension : null;
    const rows = queryMeasure(db, measure, supportedDimension, message, role);
    return new Map(rows.map((row) => [supportedDimension ? row.label : "__all__", row.value]));
  });
  const keys = new Set<string>();
  for (const map of maps) for (const key of map.keys()) if (key !== "__all__") keys.add(key);
  const labels = keys.size ? [...keys] : ["__all__"];
  const computed = labels.flatMap((label) => {
    const values = maps.map((map) => map.get(label) ?? map.get("__all__"));
    if (values.some((value) => value === undefined)) return [];
    let value = values[0]!;
    for (let index = 0; index < operators.length; index += 1) {
      const right = values[index + 1]!;
      const operator = operators[index];
      if (operator === "/" && right === 0) return [];
      value = operator === "+" ? value + right
        : operator === "-" ? value - right
          : operator === "*" ? value * right
            : value / right;
    }
    return Number.isFinite(value) ? [{ label, value }] : [];
  }).sort((a, b) => b.value - a.value).slice(0, 30);
  if (!computed.length) return null;

  const percentLike = /درصد|نرخ|حاشیه|نسبت/.test(text) && operators.includes("/");
  const scale = percentLike ? 100 : 1;
  const rows = computed.map((row) => ({ ...row, value: row.value * scale }));
  const unit: Unit = percentLike ? "percent" : measures.every((measure) => measure.unit === "rial") ? "rial" : "count";
  const formula = measures.map((measure, index) =>
    index === 0 ? measure.label : `${operators[index - 1]} ${measure.label}`
  ).join(" ") + (scale === 100 ? " × 100" : "");
  const label = dimension ? DIMENSION_TOKENS.find((item) => item.id === dimension)?.terms[0] ?? dimension : "کل";
  const table: TableWidget = {
    type: "table",
    title: "جزئیات Measure سفارشی",
    columns: dimension
      ? [{ key: "label", label, unit: "text" }, { key: "value", label: "نتیجه فرمول", unit }]
      : [{ key: "value", label: "نتیجه فرمول", unit }],
    rows: rows.map((row) => dimension ? row : { value: row.value }),
  };
  const widgets: AnalyticsWidget[] = [{
    type: "kpi",
    metricId: "custom.formula",
    title: dimension ? `برترین: ${rows[0].label}` : "Measure سفارشی",
    value: rows[0].value,
    unit,
  }];
  if (dimension) widgets.push({
    type: "chart",
    chartType: dimension === "period" ? "line" : "bar",
    title: "Measure سفارشی",
    labels: rows.map((row) => row.label),
    series: [{ metricId: "custom.formula", name: "نتیجه فرمول", values: rows.map((row) => row.value), unit }],
  });
  widgets.push(table);
  const summary = dimension
    ? rows.slice(0, 5).map((row) => `${row.label}: ${formatSemanticValue(row.value, unit)}`).join("؛ ")
    : formatSemanticValue(rows[0].value, unit);
  return {
    reply: `فرمول چندمرحله‌ای به‌صورت قطعی اجرا شد. ${summary}. فرمول: ${formula}`,
    measures: measures.map((measure) => measure.id),
    dimension,
    presentation: {
      id: `semantic-formula-${Date.now()}`,
      topic: measures.some((measure) => measure.source === "receivables") ? "receivables" : "pnl",
      title: "Measure سفارشی",
      summary,
      generatedAt,
      sourceLabel: "مفسر فرمول امن TeaShop",
      widgets,
      explainability: {
        method: "deterministic-metrics",
        evidence: [{
          metricId: "custom.formula",
          label: "Measure سفارشی",
          definition: "محاسبه چندمرحله‌ای ساخته‌شده از Measureهای پایه تأییدشده.",
          formula,
          source: [...new Set(measures.map((measure) => `management.db / ${measure.source}`))].join(" + "),
          asOf: generatedAt,
        }],
        caveats: [
          "هیچ SQL آزاد یا عدد ساخته‌شده توسط مدل اجرا نشده است.",
          "عملیات با تقدم صریح درخواست و کنترل تقسیم بر صفر اجرا شده است.",
          dimension ? "منابع مختلف بر اساس برچسب بُعد مشترک هم‌تراز شده‌اند." : "محاسبه روی کل داده فیلترشده انجام شده است.",
        ],
      },
    },
  };
}

export function isProductEmployeeProfitQuestion(message: string): boolean {
  const measures = detectMeasures(message);
  const dimensions = detectDimensions(message);
  return measures.some((measure) => measure.source === "pnl_detail")
    && dimensions.includes("employee")
    && dimensions.includes("product");
}

export function isAuthoritativeMultiDimensionResult(result: SemanticCalculationResult | null): boolean {
  return Boolean(result?.presentation.id.startsWith("semantic-matrix-"));
}

export function tryBuildSemanticCalculation(message: string, db: Database.Database): SemanticCalculationResult | null {
  const generatedAt = new Date().toISOString();
  const domainResult = tryBuildDomainSemanticAnalysis(message, db);
  if (domainResult) return domainResult;
  const measures = detectMeasures(message);
  const dimensions = detectDimensions(message);
  const role = detectRole(message);
  if (!measures.length && role && dimensions.includes("employee")) return listPeople(message, db, role, generatedAt);
  if (!measures.length) return null;
  const compound = buildCompoundCalculation(message, db, measures, dimensions[0] ?? null, role, generatedAt);
  if (compound) return compound;
  if (measures.some((measure) => measure.source === "pnl_detail") &&
      dimensions.includes("employee") && dimensions.includes("product")) {
    return buildProductEmployeeAnalysis(message, db, role, generatedAt);
  }
  const requestedDimension = dimensions[0] ?? null;
  const widgets: AnalyticsWidget[] = [];
  const summaries: string[] = [];
  const executed: MeasureDefinition[] = [];
  let effectiveDimension: DimensionId | null = requestedDimension;

  for (const measure of measures) {
    const dimension = requestedDimension && DIMENSIONS[measure.source][requestedDimension] ? requestedDimension : null;
    const rows = queryMeasure(db, measure, dimension, message, role);
    if (!rows.length) continue;
    executed.push(measure);
    if (dimension) {
      const chart: ChartWidget = {
        type: "chart",
        chartType: dimension === "period" ? "line" : "bar",
        title: `${measure.label} به تفکیک ${DIMENSION_TOKENS.find((item) => item.id === dimension)?.terms[0] ?? dimension}`,
        labels: rows.map((row) => row.label),
        series: [{ metricId: measure.id, name: measure.label, values: rows.map((row) => row.value), unit: measure.unit }],
      };
      widgets.push({
        type: "kpi", metricId: measure.id, title: `برترین: ${rows[0].label}`, value: rows[0].value, unit: measure.unit,
      } satisfies KpiWidget, chart, rankingTable(measure, rows, dimension));
      const top = rows.slice(0, 5).map((row, index) =>
        `${index + 1}) ${row.label}: ${formatSemanticValue(row.value, measure.unit)}`
      ).join("، ");
      summaries.push(`${measure.label} — ${top}`);
    } else {
      widgets.push({ type: "kpi", metricId: measure.id, title: measure.label, value: rows[0].value, unit: measure.unit });
      summaries.push(`${measure.label}: ${formatSemanticValue(rows[0].value, measure.unit)}`);
      if (requestedDimension) effectiveDimension = null;
    }
  }
  if (!executed.length) return null;
  const summary = summaries.join("؛ ");
  return {
    reply: `محاسبه قطعی انجام شد${role ? `؛ فیلتر نقش: ${roleLabel(role)}` : ""}. ${summary}. فرمول و منبع هر Measure در بخش «چرا این نتیجه؟» قابل مشاهده است.`,
    measures: executed.map((measure) => measure.id),
    dimension: effectiveDimension,
    presentation: {
      id: `semantic-${Date.now()}`,
      topic: executed.some((measure) => measure.source === "receivables") ? "receivables"
        : executed.some((measure) => measure.source === "pnl_detail") ? "pnl" : "sales",
      title: executed.length > 1 ? "تحلیل چندشاخصی سفارشی" : `تحلیل ${executed[0].label}`,
      summary,
      generatedAt,
      sourceLabel: "موتور Measure قطعی TeaShop",
      widgets,
      appliedContext: { ...calculationTimeScope(message, db, executed[0].source).context, filters: role ? [`نقش: ${roleLabel(role)}`] : [] },
      explainability: {
        method: "deterministic-metrics",
        evidence: executed.map((measure) => evidence(measure, generatedAt)),
        caveats: [
          "Measureهای مشتق‌شده از اجزای پایه محاسبه می‌شوند و مدل زبانی اجازه ساخت عدد ندارد.",
          role ? `نتیجه فقط روی نقش «${roleLabel(role)}» محاسبه شده است.` : "رتبه‌بندی فقط بین ردیف‌هایی انجام می‌شود که مقدار معتبر برای صورت و مخرج فرمول دارند.",
        ],
      },
    },
  };
}

export const SEMANTIC_MEASURE_CATALOG = Object.freeze(MEASURES.map((measure) => Object.freeze({ ...measure })));

export interface ExecutedSemanticMeasure {
  definition: Readonly<MeasureDefinition>;
  rows: ReadonlyArray<QueryRow>;
}

export function executeSemanticMeasure(
  id: string,
  db: Database.Database,
  dimension: SemanticDimensionId | null,
  message: string,
  role: SemanticPersonRole | null,
  filters: readonly CalculationFilter[] = [],
): ExecutedSemanticMeasure | null {
  const measure = MEASURES.find((item) => item.id === id);
  if (!measure) return null;
  if (dimension && !DIMENSIONS[measure.source][dimension]) return null;
  const rows = queryMeasure(db, measure, dimension, message, role, filters);
  return rows.length ? { definition: measure, rows } : null;
}
