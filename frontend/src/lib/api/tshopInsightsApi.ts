import { apiClient } from "./client";

export interface TshopInsightFilters {
  years?: string[];
  months?: string[];
  centers?: string[];
  employees?: string[];
  groups?: string[];
  types?: string[];
  entities?: string[];
}

async function getInsight<T>(path: string, filters: TshopInsightFilters): Promise<T> {
  const { data } = await apiClient.get<T>(`/tshop/${path}`, { params: filters });
  return data;
}

export const tshopInsightsApi = {
  horeca: <T>(filters: TshopInsightFilters) => getInsight<T>("horeca", filters),
  basket: <T>(filters: TshopInsightFilters) => getInsight<T>("basket", filters),
  receivables: <T>(filters: TshopInsightFilters) => getInsight<T>("receivables", filters),
  targets: <T>(filters: TshopInsightFilters) => getInsight<T>("targets", filters),
  club: <T>(filters: TshopInsightFilters) => getInsight<T>("club", filters),
  pnl: <T>(filters: TshopInsightFilters) => getInsight<T>("pnl", filters),
  ecommerce: <T>(filters: TshopInsightFilters) => getInsight<T>("ecommerce", filters),
};
