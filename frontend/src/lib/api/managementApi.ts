import { apiClient } from "./client";

export interface Period { year: number; month: number }
export interface MonthlySalesRow { year: number; month: number; netAmount: number; qty: number }
export interface NamedMetricRow { name: string; netAmount?: number; qty?: number; value?: number }
export interface ComboRow { name: string; netAmount: number; qty: number; invoiceCount: number; targetQty: number | null; achievementPct: number | null }
export interface ProfitRow { name: string; profit: number; netSales: number }

export interface ManagementDashboard {
  periods: { sales: Period | null; pnl?: Period | null; targets: Period | null };
  narrative: string[];
  headline: {
    salesAmount: number; salesQty: number; totalUnpaid: number; netProfit?: number | null; expenses?: number | null;
    salesGrowthPct: number | null; qtyGrowthPct: number | null; netProfitGrowthPct?: number | null; expenseGrowthPct?: number | null;
    salesSparkline: number[]; qtySparkline: number[]; netProfitSparkline?: number[]; expenseSparkline?: number[];
  };
  kpis: {
    grossProfit?: number | null; salesPerEmployee: number; collectionRatePct: number | null; aov: number | null;
    horecaConcentrationPct: number | null; retailConcentrationPct: number | null; dsoDays: number | null;
    customerGrowthPct: number | null; repeatPurchaseRatePct: number | null;
  };
  charts: {
    monthlySales: MonthlySalesRow[]; centerShare: NamedMetricRow[]; branches: ComboRow[]; visitors: ComboRow[];
    cashiers: ComboRow[]; topProducts: NamedMetricRow[]; productGroups: NamedMetricRow[];
  };
  rankings: {
    profitableVisitors?: ProfitRow[]; targetVisitors: ComboRow[]; profitableCashiers?: ProfitRow[]; targetCashiers: ComboRow[];
  };
  alerts: { severity: "critical" | "warning" | "notice"; title: string; detail: string }[];
}

export const managementApi = {
  dashboard: (filters: { years?: number[]; months?: number[] }) =>
    apiClient.get<ManagementDashboard>("/management/dashboard", { params: filters }).then((response) => response.data),
};
