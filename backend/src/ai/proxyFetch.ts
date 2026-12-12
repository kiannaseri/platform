import { ProxyAgent } from "undici";

type NodeProxyRequestInit = RequestInit & { dispatcher: ProxyAgent };

export function createProxyFetch(proxyUrl: string): typeof fetch {
  const parsed = new URL(proxyUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("AI_PROXY_URL must use http or https");
  }
  const dispatcher = new ProxyAgent(parsed.toString());
  return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
    fetch(input, { ...init, dispatcher } as NodeProxyRequestInit)) as typeof fetch;
}
