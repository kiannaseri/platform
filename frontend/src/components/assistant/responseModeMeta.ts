import type { AssistantResponseMode } from "../../lib/api/assistantApi";

const MODE_LABELS: Record<AssistantResponseMode, string> = {
  llm: "مدل زبانی",
  agents: "ایجنت‌ها",
  hybrid: "ترکیبی",
};

export const responseModeLabel = (mode: AssistantResponseMode): string => MODE_LABELS[mode];
