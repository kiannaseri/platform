import type { AiProvider } from "./provider";
import type { AiRuntimeConfig } from "./runtimeConfig";
import { OpenAiCompatibleProvider } from "./providers/openAiCompatibleProvider";
import { createProxyFetch } from "./proxyFetch";
import { OpenAiResponsesProvider } from "./providers/openAiResponsesProvider";
import { budgetedModelFetch } from "./tokenBudget";

interface ProviderDependencies {
  fetchImpl?: typeof fetch;
  enforceBudget?: boolean;
}

export function createAiProvider(
  config: AiRuntimeConfig,
  dependencies: ProviderDependencies = {},
): AiProvider | null {
  if (!config.enabled || !config.provider || !config.apiKey || !config.model || !config.baseUrl) return null;
  const transport = dependencies.fetchImpl ?? (config.proxyUrl ? createProxyFetch(config.proxyUrl) : fetch);
  const fetchImpl = dependencies.enforceBudget ? budgetedModelFetch(transport) : transport;
  const options = {
    nativeOpenAi: config.provider === "openai",
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl,
    authHeader: config.authHeader,
    authScheme: config.authScheme,
    timeoutMs: config.timeoutMs,
  };
  if (config.provider === "openai" && /^gpt-6(?:[.-]|$)/i.test(config.model)) return new OpenAiResponsesProvider(options, fetchImpl);
  return new OpenAiCompatibleProvider(options, fetchImpl);
}
