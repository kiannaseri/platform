import { apiClient } from "./client";

export type AgentRuntimeStatus = "idle" | "running" | "ready" | "error" | "disabled" | "unavailable";

export interface AgentRuntimeView {
  id: string;
  title: string;
  kind: "domain" | "advisory";
  userFacing: boolean;
  capabilities: string[];
  offlineCapable: boolean;
  sourceTables: string[];
  ownedSections: string[];
  enabled: boolean;
  autoRun: boolean;
  status: AgentRuntimeStatus;
  lastRunAt: string | null;
  lastMessage: string | null;
  runCount: number;
  errorCount: number;
  learnedCount: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface AgentCommentTask {
  id: number;
  commentId: number;
  targetType: string;
  targetId: string;
  agentId: string;
  status: "running" | "completed" | "failed";
  reply: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AgentOperationsResponse {
  agents: AgentRuntimeView[];
  summary: { total: number; enabled: number; running: number; errors: number; learned: number };
  commentTasks: AgentCommentTask[];
}

export const agentOperationsApi = {
  history: (id: string) => apiClient.get<Array<{ id: string; dataVersion: string; status: string; attempts: number; error: string | null; output: string | null; createdAt: string; completedAt: string | null }>>(`/agents/${encodeURIComponent(id)}/history`).then((response) => response.data),
  list: () => apiClient.get<AgentOperationsResponse>("/agents").then((response) => response.data),
  update: (id: string, patch: { enabled?: boolean; autoRun?: boolean }) =>
    apiClient.patch<AgentRuntimeView>(`/agents/${encodeURIComponent(id)}`, patch).then((response) => response.data),
  run: (id: string) =>
    apiClient.post<{ ok: true; message: string }>(`/agents/${encodeURIComponent(id)}/run`).then((response) => response.data),
};
