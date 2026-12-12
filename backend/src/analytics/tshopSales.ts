export type SalesMetric = "rial" | "quantity";
export type SalesDimension = "center" | "group" | "product" | "employee";

export interface DecompositionPathItem {
  dimension: SalesDimension;
  value: string;
}

export interface SalesAggregateRow {
  name: string;
  amount: number;
  qty: number;
}

export interface SalesDecompositionNode extends SalesAggregateRow {
  sharePct: number;
}

const ALLOWED_DIMENSIONS = new Set<SalesDimension>(["center", "group", "product", "employee"]);

export function parseDecompositionPath(raw: unknown): DecompositionPathItem[] {
  if (raw === undefined || raw === null || raw === "") return [];
  if (typeof raw !== "string") throw new Error("مسیر تحلیل نامعتبر است");

  let candidate: unknown;
  try {
    candidate = JSON.parse(raw);
  } catch {
    throw new Error("مسیر تحلیل نامعتبر است");
  }
  if (!Array.isArray(candidate) || candidate.length > 4) throw new Error("مسیر تحلیل نامعتبر است");

  const seen = new Set<SalesDimension>();
  return candidate.map((item) => {
    if (!item || typeof item !== "object") throw new Error("مسیر تحلیل نامعتبر است");
    const dimension = (item as { dimension?: unknown }).dimension;
    const value = (item as { value?: unknown }).value;
    if (typeof dimension !== "string" || !ALLOWED_DIMENSIONS.has(dimension as SalesDimension)) {
      throw new Error("بعد تحلیل نامعتبر است");
    }
    if (seen.has(dimension as SalesDimension)) throw new Error("بعد تحلیل تکراری است");
    if (typeof value !== "string" || !value.trim() || value.trim().length > 200) {
      throw new Error("مقدار مسیر تحلیل نامعتبر است");
    }
    seen.add(dimension as SalesDimension);
    return { dimension: dimension as SalesDimension, value: value.trim() };
  });
}

export function buildDecompositionNodes(
  rows: SalesAggregateRow[],
  metric: SalesMetric,
  limit = 10,
): { nodes: SalesDecompositionNode[]; remainingCount: number } {
  const key = metric === "rial" ? "amount" : "qty";
  const total = rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
  const ranked = [...rows].sort((a, b) => Number(b[key] || 0) - Number(a[key] || 0));
  const safeLimit = Math.max(1, Math.min(Math.trunc(limit), 25));
  return {
    nodes: ranked.slice(0, safeLimit).map((row) => ({
      name: row.name,
      amount: Number(row.amount || 0),
      qty: Number(row.qty || 0),
      sharePct: total > 0 ? Math.round((Number(row[key] || 0) / total) * 10_000) / 100 : 0,
    })),
    remainingCount: Math.max(0, ranked.length - safeLimit),
  };
}
