import { apiClient } from "./client";

export interface SalesPeriod { year: number; month: number }
export type SalesScoreType = "visitor" | "cashier" | "ecommerce" | "branch";
export const SCORE_LABELS: Record<SalesScoreType, string> = {
  visitor: "ویزیتور هورکا", cashier: "صندوق‌دار", ecommerce: "ایکامرس", branch: "شعبه",
};
export interface ScoreGroup {
  group: string; target: number; stretch: number;
  actualQty: number | null; actualAmount: number | null; referencePerUnit: number | null; referenceAmount: number | null;
  quantityScore: number | null; amountScore: number | null; score: number | null;
}
export interface Scorecard {
  entity: string; center: string | null; target: number; stretch: number;
  actualQty: number | null; actualAmount: number | null; referenceAmount: number | null;
  quantityScore: number | null; amountScore: number | null;
  attainmentPct: number | null; revenuePct: number | null;
  completeScore: number | null; provisionalScore: number | null;
  referenceGroups: number; totalGroups: number; details: ScoreGroup[];
  acquisition: { buyers: number; newCustomers: number; ratePct: number | null; baselinePct: number | null; score: number | null } | null;
}
export interface SalesScorecards {
  source: string; type: SalesScoreType; period: SalesPeriod | null; periods: SalesPeriod[];
  latestDay: number | null; partial: boolean; sourceQuantity: boolean; groups: string[]; rows: Scorecard[];
}
export interface AcquisitionMonth extends SalesPeriod {
  fromDay: number; toDay: number; buyers: number; newCustomers: number; otherBuyers: number;
  ratePct: number | null; previousNewCustomers: number | null; growthPct: number | null; partial: boolean;
}
export interface HorecaAcquisition {
  source: string; period: SalesPeriod | null; earliest: SalesPeriod | null; latest: SalesPeriod | null;
  employees: string[]; totals: AcquisitionMonth | null; trend: AcquisitionMonth[];
}
const base = "/sales/tshop";
export const salesPerformanceApi = {
  scores: (params: { type: SalesScoreType; year?: number; month?: number; groups?: string[] }, signal?: AbortSignal) =>
    apiClient.get<SalesScorecards>(`${base}/scorecards`, { params, signal }).then(r => r.data),
  acquisition: (params: { year?: number; month?: number; employees?: string[]; fromDay?: number; toDay?: number }, signal?: AbortSignal) =>
    apiClient.get<HorecaAcquisition>(`${base}/horeca-acquisition`, { params, signal }).then(r => r.data),
};
