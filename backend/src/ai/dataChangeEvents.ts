import type { DataChangeEvent } from "./analysisTypes";

type DataChangeSubscriber = (event: DataChangeEvent) => void | Promise<void>;
const subscribers = new Set<DataChangeSubscriber>();

export function subscribeDataChanges(subscriber: DataChangeSubscriber): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export async function notifyDataChanged(event: DataChangeEvent): Promise<void> {
  const results = await Promise.allSettled([...subscribers].map((subscriber) => subscriber(event)));
  for (const result of results) {
    if (result.status === "rejected") console.error("[data-change] subscriber failed", result.reason);
  }
}
