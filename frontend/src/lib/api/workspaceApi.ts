import { apiClient } from "./client";
import type { AnalyticsPresentation } from "../../types/analytics";

export interface TraceRequest { resultId?: string; savedId?: string; title?: string; path?: string; filters?: { years?: number[]; months?: number[]; dateFrom?: string | null; dateTo?: string | null; fields?: Record<string, string | string[]> }; offset?: number }
export interface KpiTrace { title: string; dataVersion: string | null; formula: string[]; period: string; filters: string[]; caveats: string[]; sources: Array<{ table: string; file: string; sheet: string; count: number; offset: number; lineageAvailable: boolean; rows: Array<Record<string, string | number | null>> }> }
export interface SavedCalculation { id: string; title: string; status: "ready" | "error"; error: string | null; dataVersion: string; presentation: AnalyticsPresentation | null; updatedAt: string }
export interface ManagerAction { id: string; title: string; description: string; status: "open" | "done"; createdAt: string }
export const workspaceApi = {
  provenance: (request: TraceRequest) => apiClient.post<KpiTrace>("/workspace/provenance", request).then((response) => response.data),
  saved: () => apiClient.get<{ dataVersion: string | null; items: SavedCalculation[] }>("/workspace/kpis").then((response) => response.data),
  save: (resultId: string, title: string) => apiClient.post("/workspace/kpis", { resultId, title }).then((response) => response.data),
  remove: (id: string) => apiClient.delete(`/workspace/kpis/${id}`),
  actions: () => apiClient.get<ManagerAction[]>("/workspace/actions").then((response) => response.data),
  action: (title: string, description: string) => apiClient.post<ManagerAction>("/workspace/actions", { title, description }).then((response) => response.data),
  completeAction: (id: string) => apiClient.patch(`/workspace/actions/${id}`, { status: "done" }),
  storage: () => apiClient.get<{ persistenceConfigured: boolean; ephemeral: boolean; backupCount: number }>("/workspace/storage").then((response) => response.data),
  backup: () => apiClient.post("/workspace/backup").then((response) => response.data),
};
