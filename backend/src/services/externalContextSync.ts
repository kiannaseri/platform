import { governanceRepository, type ExternalContextInput } from "../governance/governanceRepository";

const WORLD_BANK_URL = "https://api.worldbank.org/v2/country/IRN/indicator/FP.CPI.TOTL.ZG?format=json&per_page=20";

function allowedHosts(): Set<string> {
  return new Set(["api.worldbank.org", ...(process.env.EXTERNAL_CONTEXT_ALLOWED_HOSTS ?? "").split(",")]
    .map((value) => value.trim().toLowerCase()).filter(Boolean));
}

function assertTrustedUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || !allowedHosts().has(url.hostname.toLowerCase())) throw new Error(`Untrusted external context host: ${url.hostname}`);
  return url;
}

async function readJson(url: URL, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`External context source failed: ${response.status}`);
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > 1_000_000) throw new Error("External context payload is too large");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("External context response is empty");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 1_000_000) throw new Error("External context payload is too large"); chunks.push(value); }
  } finally { await reader.cancel(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function worldBankContext(payload: unknown, now: Date): ExternalContextInput | null {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return null;
  const row = payload[1].filter((item: unknown) => item && typeof item === "object" && typeof (item as { value?: unknown }).value === "number" && Number.isFinite((item as { value: number }).value) && /^\d{4}$/.test(String((item as { date?: unknown }).date)))
    .sort((a: { date: string }, b: { date: string }) => Number(b.date) - Number(a.date))[0] as { value: number; date: string } | undefined;
  if (!row) return null;
  const expires = new Date(now); expires.setUTCDate(expires.getUTCDate() + 45);
  return {
    key: "iran-inflation-world-bank",
    title: "تورم سالانه ایران — خط مبنای بانک جهانی",
    summary: `آخرین مقدار منتشرشده شاخص تورم سالانه ایران برای سال ${row.date} برابر ${Number(row.value).toLocaleString("fa-IR", { maximumFractionDigits: 2 })} درصد است. این مقدار تاریخی و با تأخیر انتشار است و نباید به‌عنوان تورم لحظه‌ای تلقی شود.`,
    sourceUrl: WORLD_BANK_URL, effectiveAt: now.toISOString(), expiresAt: expires.toISOString(), confidence: 0.85,
  };
}

function configuredContexts(payload: unknown, source: URL, now: Date): ExternalContextInput[] {
  const rows = Array.isArray(payload) ? payload : (payload && typeof payload === "object" && Array.isArray((payload as { contexts?: unknown }).contexts) ? (payload as { contexts: unknown[] }).contexts : []);
  return rows.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? "").trim().slice(0, 120);
    const summary = String(row.summary ?? "").trim().slice(0, 1500);
    if (!title || !summary) return [];
    const effectiveAt = new Date(String(row.effectiveAt ?? now.toISOString()));
    const expiresAt = new Date(String(row.expiresAt ?? new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()));
    if (!Number.isFinite(effectiveAt.valueOf()) || !Number.isFinite(expiresAt.valueOf()) || expiresAt <= effectiveAt) return [];
    const confidence = Number(row.confidence ?? 0.7);
    if (!Number.isFinite(confidence)) return [];
    let sourceUrl: URL;
    try { sourceUrl = assertTrustedUrl(String(row.sourceUrl ?? source)); } catch { return []; }
    return [{
      key: String(row.key ?? `feed-${source.hostname}-${title}`).trim().slice(0, 80),
      title, summary, effectiveAt: effectiveAt.toISOString(), expiresAt: expiresAt.toISOString(),
      confidence: Math.max(0, Math.min(1, confidence)),
      sourceUrl: sourceUrl.toString(),
    }];
  });
}

export async function syncExternalContext(fetcher: typeof fetch = fetch, now = new Date()): Promise<{ imported: number; failed: string[] }> {
  const repo = governanceRepository();
  const failed: string[] = [];
  const contexts: ExternalContextInput[] = [];
  try {
    const url = assertTrustedUrl(WORLD_BANK_URL);
    const item = worldBankContext(await readJson(url, fetcher), now);
    if (item) contexts.push(item);
  } catch (error) { failed.push(error instanceof Error ? error.message : "world-bank"); }
  const feedUrls = (process.env.EXTERNAL_CONTEXT_FEED_URLS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  for (const raw of feedUrls) {
    try {
      const url = assertTrustedUrl(raw);
      contexts.push(...configuredContexts(await readJson(url, fetcher), url, now));
    } catch (error) { failed.push(error instanceof Error ? error.message : raw); }
  }
  contexts.forEach((item) => repo.upsertExternalContext(item, "system-context-sync"));
  return { imported: contexts.length, failed };
}

export function startExternalContextScheduler(): void {
  if ((process.env.EXTERNAL_CONTEXT_AUTO_SYNC ?? "true") === "false") return;
  const run = () => void syncExternalContext().catch((error) => console.error("[external-context] sync failed", error));
  setTimeout(run, 2_000).unref();
  const hours = Math.max(1, Number(process.env.EXTERNAL_CONTEXT_SYNC_HOURS ?? 12));
  setInterval(run, hours * 60 * 60 * 1000).unref();
}
