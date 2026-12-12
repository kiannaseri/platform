import { apiClient } from "./client";
import type { AnalyticsPresentation } from "../../types/analytics";
import { useGlobalFilters } from "../../app/store/filtersStore";
import { usePageTraceStore } from "../../app/store/pageTraceStore";

export type AssistantResponseMode = "llm" | "agents" | "hybrid";
export interface ResponseExecution { kind: "model" | "model-with-tools" | "deterministic" | "control"; tools: string[]; fallbackReason?: string; verified?: boolean }
export const executionLabel = (execution: ResponseExecution): string => ({ model: "مدل زبانی", "model-with-tools": "مدل + ابزار محاسبه", deterministic: "موتور قطعی", control: "پیام وضعیت / تأیید" })[execution.kind];

export interface AssistantHistoryTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantChatResponse {
  execution?: ResponseExecution;
  reply: string;
  presentation?: AnalyticsPresentation;
  conversationId?: string;
  pendingAction?: PendingAssistantAction;
  agentTrace?: string[];
  learnedOffline?: boolean;
  responseMode?: AssistantResponseMode;
  tokenLimitReached?: boolean;
}

export interface PendingAssistantAction {
  id: string;
  title: string;
  summary: string;
  expiresAt: string;
}

export interface AssistantHistoryResponse {
  conversationId: string;
  history: Array<AssistantHistoryTurn & { createdAt?: string; presentation?: AnalyticsPresentation; appliedContext?: AnalyticsPresentation["appliedContext"] }>;
}
export interface ConversationSummary { id: string; title: string; updatedAt: string; snippet: string }

export type AssistantFeedbackRating = "helpful" | "incorrect";

export interface AssistantStatus {
  languageModelAvailable: boolean;
  languageModelConfigured: boolean;
  languageModelReason: "ok" | "not-configured" | "unauthorized" | "forbidden" | "unsupported-region" | "rate-limited" | "token-quota" | "unavailable";
  languageModelMessage: string;
  deterministicAnalyticsAvailable: boolean;
  mode: "hybrid" | "local";
  provider: "openai" | "openai-compatible" | null;
  model: string | null;
}

export interface OverviewKpi {
  label: string;
  value: string;
  trendPct: number | null;
  trendLabel: string | null;
}

export interface OverviewComparisonSide {
  label: string;
  value: string;
}

export interface OverviewComparison {
  label: string;
  a: OverviewComparisonSide;
  b: OverviewComparisonSide;
  insight: string;
}

export interface OverviewData {
  summary: string;
  kpis: OverviewKpi[];
  comparisons: OverviewComparison[];
  highlights: string[];
}

export interface AutomatedReport {
  key: "overview" | "sales" | "ecommerce" | "basket" | "targets" | "horeca" | "club" | "receivables" | "pnl" | "costs";
  title: string;
  presentation: AnalyticsPresentation;
}

export interface AutomatedAnalysisRun {
  id: string;
  status: "pending" | "running" | "completed" | "failed";
  source: "startup" | "manual-refresh" | "watcher" | "scheduled-sync" | "manual-import" | "rollback";
  datasets: string[];
  actor: string;
  dataVersion: string | null;
  mode: "hybrid" | "local" | null;
  overview: OverviewData | null;
  reports: AutomatedReport[];
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface LatestAnalysisResponse {
  active: AutomatedAnalysisRun | null;
  latestCompleted: AutomatedAnalysisRun | null;
}

// بک‌اند یا شیء کامل OverviewData را برمی‌گرداند، یا در صورت هر خطایی (نبود کلید
// Provider، JSON بدشکل یا خطای شبکه) یک شیء { error } — هرگز پرتاب/۵xx خام برای این
// مسیر نداریم (رجوع کنید به generateOverview در routes/assistant.ts بک‌اند).
export type OverviewResponse = OverviewData | { error: string };

export const assistantApi = {
  // hasImage: true فقط یک فلگ است، نه بایت‌های واقعی تصویر — قرارداد فعلی Provider
  // فقط متنی است، پس بک‌اند محتوای تصویر را دریافت نمی‌کند؛ فقط باید بداند تصویری
  // پیوست شده تا صادقانه پاسخ بدهد که نمی‌تواند
  // آن را ببیند (رجوع کنید به IMAGE_UNAVAILABLE_REPLY در routes/assistant.ts).
  chat: async (message: string, history: AssistantHistoryTurn[], hasImage = false, conversationId = "main", responseMode: AssistantResponseMode = "hybrid", requestId?: string) => {
    const { years, months, dateFrom, dateTo } = useGlobalFilters.getState();
    const local = usePageTraceStore.getState();
    const currentPath = window.location.pathname;
    const payload = { message, history, hasImage, conversationId, responseMode, requestId, currentPath,
      pageContext: { years, months, dateFrom, dateTo, fields: local.path === currentPath ? local.fields : {} } };
    for (let attempt = 0; ; attempt++) {
      try { return (await apiClient.post<AssistantChatResponse>("/assistant/chat", payload)).data; }
      catch (error) {
        const response = (error as { response?: { status?: number; data?: { code?: string } } }).response;
        if (attempt || response?.status !== 409 || response.data?.code !== "DATA_VERSION_CHANGED") throw error;
      }
    }
  },
  history: (conversationId = "main") =>
    apiClient.get<AssistantHistoryResponse>("/assistant/history", { params: { conversationId } }).then((r) => r.data),
  clearHistory: (conversationId = "main") =>
    apiClient.delete("/assistant/history", { params: { conversationId } }).then((r) => r.data),
  conversations: (search = "") => apiClient.get<ConversationSummary[]>("/assistant/conversations", { params: { search } }).then((response) => response.data),
  createConversation: (title: string, scope: "main" | "lab" = "main") => apiClient.post<ConversationSummary>("/assistant/conversations", { title, scope }).then((response) => response.data),
  renameConversation: (id: string, title: string) => apiClient.patch(`/assistant/conversations/${id}`, { title }),
  progress: (id: string) => apiClient.get<{ stage: string; done: boolean }>(`/assistant/progress/${id}`).then((response) => response.data),
  overview: () => apiClient.get<OverviewResponse>("/assistant/overview").then((r) => r.data),
  latestAnalysis: () => apiClient.get<LatestAnalysisResponse>("/assistant/analysis/latest").then((r) => r.data),
  analysisHistory: (limit = 20) => apiClient.get<AutomatedAnalysisRun[]>("/assistant/analysis/history", { params: { limit } }).then((r) => r.data),
  presentation: (message: string) => apiClient.post<AnalyticsPresentation>("/assistant/presentation", { message }).then((r) => r.data),
  status: () => apiClient.get<AssistantStatus>("/assistant/status").then((r) => r.data),
  feedback: (payload: { question: string; answer: string; rating: AssistantFeedbackRating; correction?: string }) =>
    apiClient.post("/assistant/feedback", payload).then((r) => r.data),
  confirmAction: (id: string) => apiClient.post<{ reply: string; status: "confirmed" }>(`/assistant/actions/${id}/confirm`).then((r) => r.data),
  cancelAction: (id: string) => apiClient.post<{ reply: string; status: "cancelled" }>(`/assistant/actions/${id}/cancel`).then((r) => r.data),
};
