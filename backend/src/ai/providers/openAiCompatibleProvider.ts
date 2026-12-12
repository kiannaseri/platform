import {
  AiProviderError,
  type AiCompletionRequest,
  type AiMessage,
  type AiProvider,
  type AiToolCompletionRequest,
  type AiToolCompletionResult,
} from "../provider";

export interface OpenAiCompatibleProviderOptions {
  nativeOpenAi?: boolean;
  apiKey: string;
  model: string;
  baseUrl: string;
  authHeader: string;
  authScheme: string;
  timeoutMs: number;
}

interface OpenAiCompatibleResponse {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

function serializeMessages(messages: readonly AiMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => {
    if (message.role === "tool") {
      return { role: "tool", content: message.content, tool_call_id: message.toolCallId };
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      return {
        role: "assistant",
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly id: "openai" | "openai-compatible";
  readonly model: string;
  private readonly options: OpenAiCompatibleProviderOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAiCompatibleProviderOptions, fetchImpl: typeof fetch = fetch) {
    this.options = { ...options, baseUrl: options.baseUrl.replace(/\/+$/, "") };
    this.id = options.nativeOpenAi ? "openai" : "openai-compatible";
    this.model = options.model;
    this.fetchImpl = fetchImpl;
  }

  async complete(request: AiCompletionRequest): Promise<string> {
    const payload = await this.request(request, true);
    return (payload.choices?.[0]?.message?.content ?? "").trim();
  }

  async completeWithTools(request: AiToolCompletionRequest): Promise<AiToolCompletionResult> {
    const payload = await this.request(request, false);
    const message = payload.choices?.[0]?.message;
    return {
      content: (message?.content ?? "").trim(),
      toolCalls: (message?.tool_calls ?? []).flatMap((call, index) => {
        const name = call.function?.name;
        if (call.type !== "function" || !name) return [];
        return [{
          id: call.id || `call-${index + 1}`,
          name,
          arguments: call.function?.arguments ?? "{}",
        }];
      }),
    };
  }

  private async request(request: AiCompletionRequest | AiToolCompletionRequest, allowJsonRetry: boolean): Promise<OpenAiCompatibleResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
    const authValue = this.options.authScheme
      ? `${this.options.authScheme} ${this.options.apiKey}`
      : this.options.apiKey;
    const toolRequest = "tools" in request;

    try {
      const send = (includeResponseFormat: boolean) => this.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          [this.options.authHeader]: authValue,
        },
        body: JSON.stringify({
          model: this.model,
          messages: serializeMessages(request.messages),
          ...(this.options.nativeOpenAi
            ? { max_completion_tokens: request.maxTokens ?? 2048, store: false }
            : { temperature: request.temperature, max_tokens: request.maxTokens ?? 2048 }),
          response_format: includeResponseFormat && request.responseFormat === "json_object"
            ? { type: "json_object" }
            : undefined,
          tools: toolRequest ? request.tools.map((tool) => ({ type: "function", function: tool })) : undefined,
          tool_choice: toolRequest ? request.toolChoice ?? "auto" : undefined,
        }),
        signal: request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal,
      });
      let response = await send(true);
      if (!response.ok && allowJsonRetry && request.responseFormat === "json_object" && [400, 404, 422].includes(response.status)) {
        response = await send(false);
      }
      if (!response.ok) {
        throw new AiProviderError("AI provider request failed", {
          provider: this.id,
          status: response.status,
          retryable: response.status === 429 || response.status >= 500,
        });
      }
      const payload = await response.json() as OpenAiCompatibleResponse;
      if (["length", "content_filter"].includes(payload.choices?.[0]?.finish_reason ?? "")) {
        throw new AiProviderError("AI provider output truncated or filtered", { provider: this.id, retryable: false });
      }
      return payload;
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      throw new AiProviderError("AI provider request failed", {
        provider: this.id,
        retryable: true,
        cause: error,
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}
