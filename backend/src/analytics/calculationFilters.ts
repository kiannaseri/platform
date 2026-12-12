/** Shared allowlist used by formula execution, provenance and UI-context checks. */
export type CalculationField = "center" | "employee" | "customer" | "product" | "group";
export interface CalculationFilter { field: CalculationField; value: string }
const COLUMNS: Record<string, Partial<Record<CalculationField, string>>> = {
  sales_lines: { center: "center", employee: "employee", customer: "customer_name", product: "product_name", group: "product_group" },
  pnl_detail: { center: "center", employee: "person", customer: "customer_name", product: "product_name" },
  receivables: { employee: "visitor", customer: "customer_name", group: "customer_group" },
  club_lines: { center: "center", employee: "cashier", customer: "customer_name", product: "product_name" },
  pnl_summary: {},
};
export function parseCalculationFilters(raw: unknown): CalculationFilter[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 20) return null;
  const result: CalculationFilter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const value = item as Record<string, unknown>;
    if (!["center", "employee", "customer", "product", "group"].includes(String(value.field)) || typeof value.value !== "string" || !value.value.trim() || value.value.length > 120) return null;
    result.push({ field: value.field as CalculationField, value: value.value.trim() });
  }
  return result;
}
export function explicitChannelFilters(question: string): CalculationFilter[] {
  const text = question.replace(/\u200c/g, " ");
  return /ایکامرس|ای ?کامرس|e-?commerce/i.test(text) ? [{ field: "center", value: "e-commerce" }]
    : /هورکا/.test(text) ? [{ field: "center", value: "هورکا" }] : [];
}
export function calculationFilterScope(table: string, filters: readonly CalculationFilter[]) {
  const clauses: string[] = []; const params: Record<string, string> = {};
  for (const [index, filter] of filters.entries()) {
    const column = COLUMNS[table]?.[filter.field];
    if (!column) throw new Error(`unsupported-source-filter:${table}:${filter.field}`);
    clauses.push(`${column}=@calcFilter${index}`); params[`calcFilter${index}`] = filter.value;
  }
  return { clauses, params };
}
