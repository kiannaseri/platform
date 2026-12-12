import { AiProviderError, type AiProvider, type AiMessage, type AiCompletionRequest, type AiToolCompletionRequest, type AiToolCompletionResult } from "../provider";
import type { OpenAiCompatibleProviderOptions } from "./openAiCompatibleProvider";

type ResponseItem = NonNullable<AiMessage["responseItems"]>[number];

export class OpenAiResponsesProvider implements AiProvider {
  readonly id = "openai";
  readonly model: string;

  constructor(private readonly options: OpenAiCompatibleProviderOptions, private readonly transport: typeof fetch = fetch) {
    this.model = options.model;
  }

  async complete(request: AiCompletionRequest): Promise<string> {
    return (await this.completeResponse(request)).content;
  }

  async completeWithTools(request: AiToolCompletionRequest): Promise<AiToolCompletionResult> {
    return this.completeResponse(request);
  }

  private async completeResponse(request: AiCompletionRequest | AiToolCompletionRequest): Promise<AiToolCompletionResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);
    const toolRequest = "tools" in request && request.tools.length ? request : null;
    try {
      const response = await this.transport(`${this.options.baseUrl.replace(/\/+$/, "")}/responses`, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json", Authorization: `Bearer ${this.options.apiKey}` },
        signal: request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal,
        body: JSON.stringify({
          model: this.model,
          store: false,
          include: ["reasoning.encrypted_content"],
          reasoning: { effort: "low" },
          max_output_tokens: Math.max(16, request.maxTokens ?? 2048),
          input: responseInput(request.messages),
          ...(toolRequest ? {
            tools: toolRequest.tools.map((tool) => ({ type: "function", ...tool, strict: false })),
            tool_choice: toolRequest.toolChoice ?? "auto",
          } : {}),
          ...(request.responseFormat === "json_object" ? { text: { format: { type: "json_object" } } } : {}),
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: { code?: string } } | null;
        const value = payload?.error?.code;
        const code = value && /^[a-z0-9_]{1,60}$/i.test(value) ? value : undefined;
        throw new AiProviderError("OpenAI Responses request failed" + (code ? " (" + code + ")" : ""), {
          provider: this.id, status: response.status, upstreamCode: code, retryable: response.status === 429 || response.status >= 500,
        });
      }
      const payload = await response.json() as { status?: string; output?: ResponseItem[] };
      if (payload.status !== "completed" || !Array.isArray(payload.output)) throw new AiProviderError("OpenAI response incomplete", { provider: this.id });
      const text = payload.output.flatMap((item) => item.type === "message" && Array.isArray(item.content)
        ? item.content.flatMap((part: { type?: string; text?: string }) => part.type === "output_text" && typeof part.text === "string" ? [part.text] : [])
        : []);
      const toolCalls = payload.output.flatMap((item) => item.type === "function_call"
        && typeof item.call_id === "string" && typeof item.name === "string" && typeof item.arguments === "string"
        ? [{ id: item.call_id, name: item.name, arguments: item.arguments }] : []);
      return { content: text.join("\n").trim(), toolCalls, responseItems: payload.output };
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      throw new AiProviderError("OpenAI Responses transport failed", { provider: this.id, retryable: true, cause: error });
    } finally { clearTimeout(timer); }
  }
}

function responseInput(messages: readonly AiMessage[]): ResponseItem[] {
  const input: ResponseItem[] = [];
  for (const message of messages) {
    if (message.role === "tool") {
      input.push({ type: "function_call_output", call_id: message.toolCallId, output: message.content });
    } else if (message.role === "assistant" && message.responseItems?.length) {
      // GPT-6.2 needs the complete prior output, including encrypted reasoning,
      // for stateless tool calls. The items live only in this request's loop.
      input.push(...message.responseItems);
    } else {
      if (message.content) input.push({ type: "message", role: message.role === "system" ? "developer" : message.role, content: message.content });
      for (const call of message.toolCalls ?? []) input.push({ type: "function_call", call_id: call.id, name: call.name, arguments: call.arguments });
    }
  }
  return input;
}
