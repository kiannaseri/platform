import { create } from "zustand";
import { apiClient } from "../../lib/api/client";

export type EtlModuleMeta = Record<string, string> | null;
const REFRESH_POLL_INTERVAL_MS = 1_500;
const REFRESH_MAX_POLLS = 160;

export interface EtlLastStatus {
  success: boolean;
  error?: string;
  ranAt: string;
  source: "manual" | "watcher" | "scheduled";
}

interface EtlMetaState {
  meta: Record<string, EtlModuleMeta>;
  lastRunStatus: Record<string, EtlLastStatus>;
  dataRevision: number;
  loading: boolean;
  refreshing: boolean;
  fetchMeta: () => Promise<void>;
  fetchStatus: () => Promise<void>;
  refresh: () => Promise<boolean>;
  latestUpdateJalali: () => string | null;
  failedModules: () => string[];
}

export const useEtlMetaStore = create<EtlMetaState>((set, get) => ({
  meta: {},
  lastRunStatus: {},
  dataRevision: 0,
  loading: false,
  refreshing: false,

  fetchMeta: async () => {
    set({ loading: true });
    try {
      const { data } = await apiClient.get("/meta");
      set((state) => {
        const previous = state.meta.sales?.generated_at_iso;
        const next = data?.sales?.generated_at_iso;
        return { meta: data, dataRevision: state.dataRevision + (previous && next && previous !== next ? 1 : 0) };
      });
    } finally {
      set({ loading: false });
    }
  },

  fetchStatus: async () => {
    try {
      const { data } = await apiClient.get("/refresh/status");
      set({ lastRunStatus: data?.lastRunStatus ?? {} });
    } catch {
      // خطای شبکه در چک وضعیت نباید کل هدر را خراب کند؛ فقط نادیده گرفته می‌شود
    }
  },

  refresh: async () => {
    set({ refreshing: true });
    try {
      const { data } = await apiClient.post("/refresh", {});
      if (!data?.success) return false;
      let pollCount = 0;
      while (get().refreshing && pollCount < REFRESH_MAX_POLLS) {
        await new Promise((resolve) => window.setTimeout(resolve, REFRESH_POLL_INTERVAL_MS));
        pollCount += 1;
        try {
          const { data: status } = await apiClient.get("/refresh/status");
          set({ lastRunStatus: status?.lastRunStatus ?? {} });
          if (!status?.inProgress) {
            await get().fetchMeta();
            return status?.refreshStatus?.phase === "completed" || status?.lastRunStatus?.tshop?.success === true;
          }
        } catch {
          // قطعی موقت شبکه حین polling نباید پردازش سمت سرور را متوقف کند.
        }
      }
      await Promise.all([get().fetchMeta(), get().fetchStatus()]);
      return false;
    } catch {
      return false;
    } finally {
      set({ refreshing: false });
    }
  },

  latestUpdateJalali: () => {
    const values = Object.values(get().meta)
      .map((m) => m?.generated_at_jalali)
      .filter((v): v is string => Boolean(v));
    if (!values.length) return null;
    return values.sort().at(-1) ?? null;
  },

  failedModules: () => {
    return Object.entries(get().lastRunStatus)
      .filter(([, s]) => s && !s.success)
      .map(([module]) => module);
  },
}));
