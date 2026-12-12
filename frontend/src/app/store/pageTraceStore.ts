import { useEffect } from "react";
import { create } from "zustand";
interface PageTraceState { path: string; fields: Record<string, string[]>; set: (path: string, fields: Record<string, string[]>) => void }
export const usePageTraceStore = create<PageTraceState>((set) => ({ path: "", fields: {}, set: (path, fields) => set({ path, fields }) }));
export function usePageTraceFilters(fields: Record<string, string[]>) {
  const serialized = JSON.stringify(fields);
  useEffect(() => { usePageTraceStore.getState().set(window.location.pathname, JSON.parse(serialized)); }, [serialized]);
}
