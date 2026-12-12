import { apiClient } from "./client";

export interface StockTransfer { code: string; name: string; from: string; to: string; qty: number; value: number; fromDays: number | null; toDays: number | null; reason: string }
export interface StockOverview {
  available: boolean; sample?: boolean; warnings?: string[]; stockUpdatedAt?: string;
  salesFrom?: string | null; salesUntil?: string | null; windowDays?: number; message?: string;
  valueBasis?: "cost" | "sale"; unpricedProducts?: number;
  summary?: { warehouses: number; products: number; totalQty: number; totalValue: number; deadValue: number; deadCount: number; runningOutCount: number; overstockValue: number; transferCount: number; transferValue: number };
  warehouses?: { warehouse: string; center: string | null; value: number; qty: number; products: number }[];
  coverage?: {
    statusSummary: { status: string; count: number; value: number }[];
    runningOut: CoverageRow[]; overstocked: CoverageRow[];
  };
  heatmap?: { warehouses: string[]; groups: string[]; cells: [number, number, number][] };
  dead?: { code: string; name: string; group: string; qty: number; value: number; daysSinceLastSale: number | null; lastSaleDate: string | null; warehouses: string[] }[];
  transfers?: StockTransfer[];
  abc?: { classes: { cls: string; productCount: number; salesShare: number; stockValue: number; stockShare: number }[]; pareto: { code: string; name: string; amount: number; cumulativePct: number; cls: string }[]; productCount: number };
}
export interface CoverageRow { group: string; code: string; name: string; qty: number; dailySales: number; days: number | null; status: string; value: number }

export const stockApi = {
  overview: async () => (await apiClient.get<StockOverview>("/stock/overview")).data,
  template: async () => (await apiClient.get<Blob>("/stock/template", { responseType: "blob" })).data,
  upload: async (file: File) => (await apiClient.post<{ ok: boolean; rows: number; warehouses: number; warnings: string[] }>("/stock/source", file, { headers: { "Content-Type": "application/octet-stream" } })).data,
};
