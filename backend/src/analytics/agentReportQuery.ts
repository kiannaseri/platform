import type Database from "better-sqlite3";
import { buildPresentation, type AnalyticsPresentation, type AnalyticsSnapshot } from "./presentation";
import { gatherAnalyticsSnapshotFromDb } from "./snapshotCore";

export type AgentReportOperation = "calculate" | "filter" | "exclude";
export type AgentSalesMetric = "rial" | "quantity";
export type AgentFilterDimension = "year" | "month" | "center" | "employee" | "group" | "product" | "customer";

export interface AgentFilter {
  dimension: AgentFilterDimension;
  label: string;
  value: string;
  mode: "include" | "exclude";
}

export interface AgentReportRequest {
  operation: AgentReportOperation;
  metric: AgentSalesMetric;
  filters: AgentFilter[];
  mutatesSourceData: false;
}

export interface AgentReportCatalog {
  centers: string[];
  employees: string[];
  groups: string[];
  products: string[];
  customers: string[];
}

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const DIMENSION_LABELS: Record<AgentFilterDimension, string> = {
  year: "سال", month: "ماه", center: "مرکز فروش", employee: "کارمند فروش",
  group: "گروه کالا", product: "محصول", customer: "مشتری",
};

function normalize(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

function uniqueFilters(filters: AgentFilter[]): AgentFilter[] {
  const seen = new Set<string>();
  return filters.filter((filter) => {
    const key = `${filter.dimension}:${filter.mode}:${filter.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function exclusionMode(text: string): "include" | "exclude" {
  return /(بدون|به جز|بجز|مستثن[ای]|از گزارش حذف|حذف کن|کنار بگذار|در نظر نگیر)/i.test(text) ? "exclude" : "include";
}

export function parseAgentReportRequest(message: string, catalog: AgentReportCatalog): AgentReportRequest {
  const text = normalize(message);
  const mode = exclusionMode(text);
  const filters: AgentFilter[] = [];
  const year = text.match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  if (year) filters.push({ dimension: "year", label: DIMENSION_LABELS.year, value: year, mode: "include" });
  MONTHS.forEach((month, index) => {
    const token = normalize(month).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[\\s،,.؛])${token}($|[\\s،,.؛])`, "i").test(text)) {
      filters.push({ dimension: "month", label: DIMENSION_LABELS.month, value: String(index + 1), mode: "include" });
    }
  });

  const sources: Array<[AgentFilterDimension, string[]]> = [
    ["center", catalog.centers], ["employee", catalog.employees], ["product", catalog.products],
    ["group", catalog.groups], ["customer", catalog.customers],
  ];
  for (const [dimension, values] of sources) {
    for (const value of [...values].sort((a, b) => b.length - a.length)) {
      if (value && text.includes(normalize(value))) {
        filters.push({ dimension, label: DIMENSION_LABELS[dimension], value, mode });
      }
    }
  }

  return {
    operation: mode === "exclude" ? "exclude" : filters.length > 0 ? "calculate" : /فیلتر|نمایش|گزارش/i.test(text) ? "filter" : "calculate",
    metric: /تعداد|تعدادی|واحد/i.test(text) ? "quantity" : "rial",
    filters: uniqueFilters(filters),
    mutatesSourceData: false,
  };
}

function distinct(db: Database.Database, column: string): string[] {
  return (db.prepare(`SELECT DISTINCT ${column} AS value FROM sales_lines WHERE TRIM(COALESCE(${column}, '')) <> '' ORDER BY value`).all() as { value: string }[])
    .map((row) => row.value);
}

export function loadAgentReportCatalog(db: Database.Database): AgentReportCatalog {
  return {
    centers: distinct(db, "center"), employees: distinct(db, "employee"), groups: distinct(db, "product_group"),
    products: distinct(db, "product_name"), customers: distinct(db, "customer_name"),
  };
}

const COLUMN_BY_DIMENSION: Record<AgentFilterDimension, string> = {
  year: "year_jalali", month: "month_num", center: "center", employee: "employee",
  group: "product_group", product: "product_name", customer: "customer_name",
};

function filteredSalesSnapshot(db: Database.Database, request: AgentReportRequest): AnalyticsSnapshot {
  const base = gatherAnalyticsSnapshotFromDb(db);
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  request.filters.forEach((filter, index) => {
    const key = `filter${index}`;
    params[key] = filter.dimension === "year" || filter.dimension === "month" ? Number(filter.value) : filter.value;
    clauses.push(`${COLUMN_BY_DIMENSION[filter.dimension]} ${filter.mode === "exclude" ? "<>" : "="} @${key}`);
  });
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db.prepare(`
    SELECT year_jalali AS year, month_num AS month, SUM(net_amount) AS amount, SUM(qty) AS quantity,
           COUNT(DISTINCT invoice_key) AS invoiceCount
    FROM sales_lines ${where}
    GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num
  `).all(params) as Array<{ year: number; month: number; amount: number; quantity: number; invoiceCount: number }>;
  const hasTimeFilter = request.filters.some((filter) => filter.dimension === "year" || filter.dimension === "month");
  const current = hasTimeFilter
    ? rows.reduce((sum, row) => ({ ...sum, amount: sum.amount + (row.amount || 0), quantity: sum.quantity + (row.quantity || 0), invoiceCount: sum.invoiceCount + (row.invoiceCount || 0) }), { amount: 0, quantity: 0, invoiceCount: 0 })
    : rows.at(-1) ?? { amount: 0, quantity: 0, invoiceCount: 0 };
  const previous = hasTimeFilter ? { amount: 0 } : rows.at(-2) ?? { amount: 0 };
  return {
    ...base,
    sales: {
      netAmount: current.amount || 0,
      quantity: current.quantity || 0,
      invoiceCount: current.invoiceCount || 0,
      previousNetAmount: previous.amount || 0,
      monthly: rows.slice(-12).map((row) => ({ label: `${row.year}/${String(row.month).padStart(2, "0")}`, value: request.metric === "quantity" ? row.quantity || 0 : row.amount || 0 })),
    },
  };
}

export function buildAgentPresentation(message: string, db: Database.Database): { presentation: AnalyticsPresentation; request: AgentReportRequest } {
  const request = parseAgentReportRequest(message, loadAgentReportCatalog(db));
  const snapshot = filteredSalesSnapshot(db, request);
  const presentation = buildPresentation(message.includes("فروش") ? message : `تحلیل فروش ${message}`, snapshot);
  presentation.queryContext = {
    operation: request.operation,
    metric: request.metric,
    filters: request.filters,
    sourceDataMutated: false,
  };
  if (request.filters.length) {
    presentation.sourceLabel = "داده تأییدشده با فیلتر ایجنت";
    presentation.explainability.caveats.unshift(
      request.operation === "exclude"
        ? "حذف فقط روی نمای این گزارش اعمال شده است؛ هیچ ردیفی از فایل یا دیتابیس منبع پاک نشده است."
        : "فیلترهای تشخیص‌داده‌شده فقط روی محاسبات فروش این گزارش اعمال شده‌اند.",
    );
  }
  return { presentation, request };
}
