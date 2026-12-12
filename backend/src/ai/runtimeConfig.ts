export type AiProviderId = "openai" | "openai-compatible";

export interface AiRuntimeConfig {
  enabled: boolean;
  provider: AiProviderId | null;
  apiKey: string;
  model: string;
  baseUrl: string;
  authHeader: string;
  authScheme: string;
  timeoutMs: number;
  proxyUrl: string;
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  return values.find((value) => value?.trim())?.trim() ?? "";
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const OPENAI_API = "https://api.openai.com/v1";

export function resolveAiRuntimeConfig(env: Readonly<Record<string, string | undefined>>): AiRuntimeConfig {
  const requested = env.AI_PROVIDER?.trim().toLowerCase() || "openai";
  // Old deployments with Groq settings start in local mode during migration.
  const provider = requested === "openai" || requested === "openai-compatible" ? requested : null;
  const apiKey = provider === "openai" ? firstNonEmpty(env.OPENAI_API_KEY) : provider ? firstNonEmpty(env.AI_API_KEY) : "";
  const model = provider ? firstNonEmpty(env.AI_MODEL) : "";
  const compatible = provider === "openai-compatible";
  let baseUrl = OPENAI_API;
  if (compatible) {
    const raw = firstNonEmpty(env.AI_BASE_URL);
    try {
      const url = new URL(raw);
      baseUrl = url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash
        && url.hostname !== "api.groq.com" ? url.href.replace(/\/+$/, "") : "";
    } catch { baseUrl = ""; }
  }
  return {
    enabled: /^(true|1|on)$/i.test(env.AI_ENABLED?.trim() ?? "") && Boolean(provider && model && apiKey && baseUrl),
    provider, apiKey, model, baseUrl,
    authHeader: compatible ? firstNonEmpty(env.AI_AUTH_HEADER, "Authorization") : "Authorization",
    authScheme: compatible && env.AI_AUTH_SCHEME !== undefined ? env.AI_AUTH_SCHEME.trim() : "Bearer",
    timeoutMs: parsePositiveInteger(env.AI_TIMEOUT_MS, 45_000),
    proxyUrl: compatible ? firstNonEmpty(env.AI_PROXY_URL) : "",
  };
}
