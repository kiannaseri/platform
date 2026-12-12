interface Progress { stage: string; done: boolean; updatedAt: string }
const items = new Map<string, Progress>();
export function updateChatProgress(username: string, requestId: string, stage: string, done = false) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(requestId)) return;
  items.set(`${username}:${requestId}`, { stage, done, updatedAt: new Date().toISOString() });
  if (items.size > 1000) for (const [key, value] of items) if (Date.now() - Date.parse(value.updatedAt) > 15 * 60_000) items.delete(key);
}
export function readChatProgress(username: string, requestId: string): Progress | null { return items.get(`${username}:${requestId}`) ?? null; }
