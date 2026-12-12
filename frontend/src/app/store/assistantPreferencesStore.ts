import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AssistantResponseMode } from "../../lib/api/assistantApi";

interface AssistantPreferencesState {
  responseMode: AssistantResponseMode;
  setResponseMode: (mode: AssistantResponseMode) => void;
}

export const useAssistantPreferencesStore = create<AssistantPreferencesState>()(
  persist(
    (set) => ({
      responseMode: "hybrid",
      setResponseMode: (responseMode) => set({ responseMode }),
    }),
    {
      name: "tshop-assistant-preferences",
      version: 1,
    },
  ),
);
