import { apiClient } from "./client";
import type { AnalyticsPresentation } from "../../types/analytics";

export interface ManagementFact { id: string; presentationId: string; metricId: string; label: string; value: number; unit: "rial" | "percent" | "count"; period: string; filters: string[]; sources: AnalyticsPresentation["explainability"]["evidence"] }
export interface ManagementProposal { title: string; rationale: string; ownerRole: string; successMetric: string; evidenceIds: string[]; status: "proposed"; presentationId: string; metricId: string }
export interface ManagementAdvice {
  dataVersion: string; generatedAt: string; facts: ManagementFact[];
  interpretations: Array<{ text: string; evidenceIds: string[] }>;
  hypotheses: Array<{ text: string; test: string; evidenceIds: string[] }>;
  missingEvidence: string[]; actions: ManagementProposal[]; caveats: string[];
  externalContext: Array<{ key: string; title: string; summary: string; effectiveAt: string; expiresAt: string; confidence: number; sourceUrl: string }>;
}
export interface ManagementMemory { id: string; kind: "preference" | "experience" | "method"; title: string; content: string; audience: "owner" | "all"; status: "pending" | "approved" | "rejected" | "revoked"; submittedBy: string; reviewedBy: string | null; updatedAt: string }
export interface ManagementDecision { id: string; title: string; rationale: string; ownerLabel: string; dueAt: string; metricId: string; unit: "rial" | "percent" | "count"; baseline: number; actual: number | null; delta: number | null; target: number; direction: "at-least" | "at-most"; targetMet: boolean | null; dataVersion: string; status: "tracking" | "needs-review"; error: string | null }
export interface MeetingBrief { title: string; dataVersion: string; generatedAt: string; advice: ManagementAdvice; presentations: AnalyticsPresentation[]; decisions: ManagementDecision[]; markdown: string }
const base = "/workspace/management";
export const managementIntelligenceApi = {
  briefing: () => apiClient.get<MeetingBrief>(`${base}/briefing`).then((r) => r.data),
  advice: (resultId: string) => apiClient.post<ManagementAdvice>(`${base}/advice`, { resultId }).then((r) => r.data),
  memory: () => apiClient.get<ManagementMemory[]>(`${base}/memory`).then((r) => r.data),
  propose: (input: { kind: ManagementMemory["kind"]; title: string; content: string; audience: "all" | "owner"; resultId?: string }) => apiClient.post<ManagementMemory>(`${base}/memory`, input).then((r) => r.data),
  review: (id: string, status: "approved" | "rejected" | "revoked") => apiClient.post<ManagementMemory>(`${base}/memory/${id}/review`, { status }).then((r) => r.data),
  replay: (id: string) => apiClient.post<AnalyticsPresentation>(`${base}/memory/${id}/replay`).then((r) => r.data),
  decisions: () => apiClient.get<ManagementDecision[]>(`${base}/decisions`).then((r) => r.data),
  confirmDecision: (input: { resultId: string; title: string; rationale: string; ownerLabel: string; dueAt: string; successMetricId: string; target: number; direction: "at-least" | "at-most" }) => apiClient.post<ManagementDecision>(`${base}/decisions`, input).then((r) => r.data),
};
