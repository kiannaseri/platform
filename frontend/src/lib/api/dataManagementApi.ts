import { apiClient } from "./client";

export interface DatasetDescriptor {
  id: "sales" | "inventory" | "finance";
  title: string;
  description: string;
  targetTable: string;
  acceptedFormats: string[];
  requiredColumns: { key: string; label: string }[];
}

export interface ImportValidationError {
  row: number;
  field: string;
  code: "required" | "invalid" | "duplicate";
  message: string;
}

export interface ImportJob {
  id: string;
  datasetId: DatasetDescriptor["id"];
  fileName: string;
  status: "ready" | "rejected" | "published" | "rolled_back";
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorCount: number;
  errors: ImportValidationError[];
  previewRows: Record<string, unknown>[];
  actor: string;
  createdAt: string;
  publishedAt: string | null;
  rolledBackAt: string | null;
}

export interface AuditEntry {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details_json: string | null;
  ip_address: string | null;
  created_at: string;
}

export type TshopSourceKey = "sales" | "pnlDetail" | "receivables" | "pnlSummary" | "club";
export interface TshopSourceStatus {
  key: TshopSourceKey;
  fileName: string;
  present: boolean;
  sizeBytes: number | null;
  updatedAt: string | null;
  expectedColumns?: number | null;
  schemaPinned?: boolean;
}
export interface TshopRefreshResult {
  success: true;
  builtAt: string;
  dataVersion: string;
  analysisScheduled: boolean;
  unchanged?: boolean;
  counts: Record<string, number>;
}
export interface TshopRefreshStatus {
  phase: "idle" | "queued" | "running" | "completed" | "failed";
  trigger?: string;
  inProgress: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  result: TshopRefreshResult | null;
}
export interface ExternalContextInput {
  key: string;
  title: string;
  summary: string;
  sourceUrl: string;
  effectiveAt: string;
  expiresAt: string;
  confidence: number;
}
export interface AssistantFeedback {
  id: number; question: string; answer: string; rating: "helpful" | "incorrect"; correction: string | null;
  status: "pending" | "approved" | "rejected"; submittedBy: string; createdAt: string;
}

export const dataManagementApi = {
  tshopSources: () => apiClient.get<TshopSourceStatus[]>("/data-management/tshop/sources").then((response) => response.data),
  uploadTshopSource: (key: TshopSourceKey, content: ArrayBuffer) =>
    apiClient.post<{ source: TshopSourceStatus; refresh: null; refreshScheduled: boolean; waitingForSources?: boolean; refreshStatus: TshopRefreshStatus }>(
      `/data-management/tshop/sources/${key}`,
      content,
      { headers: { "Content-Type": "application/octet-stream" } },
    ).then((response) => response.data),
  rebuildTshop: () => apiClient.post<{ scheduled: boolean; status: TshopRefreshStatus }>("/data-management/tshop/rebuild").then((response) => response.data),
  rollbackTshop: () => apiClient.post<TshopRefreshResult>("/data-management/tshop/rollback").then((response) => response.data),
  tshopRefreshStatus: () =>
    apiClient.get<TshopRefreshStatus>("/data-management/tshop/refresh-status").then((response) => response.data),
  datasets: () => apiClient.get<DatasetDescriptor[]>("/data-management/datasets").then((response) => response.data),
  imports: () => apiClient.get<ImportJob[]>("/data-management/imports").then((response) => response.data),
  preview: (payload: { datasetId: DatasetDescriptor["id"]; fileName: string; content?: string; contentBase64?: string }) =>
    apiClient.post<ImportJob>("/data-management/imports/preview", payload).then((response) => response.data),
  publish: (id: string) => apiClient.post<ImportJob>(`/data-management/imports/${id}/publish`).then((response) => response.data),
  rollback: (id: string) => apiClient.post<ImportJob>(`/data-management/imports/${id}/rollback`).then((response) => response.data),
  template: (datasetId: DatasetDescriptor["id"]) =>
    apiClient.get(`/data-management/datasets/${datasetId}/template`, { responseType: "blob" }).then((response) => response.data as Blob),
  audit: () => apiClient.get<AuditEntry[]>("/audit", { params: { limit: 30 } }).then((response) => response.data),
  saveExternalContext: (payload: ExternalContextInput) => apiClient.post<{ success: true; key: string }>("/assistant/external-context", payload).then((response) => response.data),
  syncExternalContext: () => apiClient.post<{ imported: number; failed: string[] }>("/assistant/external-context/sync").then((response) => response.data),
  feedback: (status?: AssistantFeedback["status"]) => apiClient.get<AssistantFeedback[]>("/assistant/feedback", { params: status ? { status } : undefined }).then((response) => response.data),
  reviewFeedback: (id: number, status: "approved" | "rejected") => apiClient.post<AssistantFeedback>(`/assistant/feedback/${id}/review`, { status }).then((response) => response.data),
};
