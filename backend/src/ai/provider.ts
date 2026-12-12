export type AiMessageRole = "system" | "user" | "assistant" | "tool";

export interface AiToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface AiMessage {
  role: AiMessageRole;
  content: string;
  toolCalls?: readonly AiToolCall[];
  toolCallId?: string;
  name?: string;
  responseItems?: readonly Record<string, unknown>[];
}

export interface AiToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AiCompletionRequest {
  signal?: AbortSignal;
  messages: readonly AiMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "json_object";
}

export interface AiToolCompletionRequest extends AiCompletionRequest {
  tools: readonly AiToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
}

export interface AiToolCompletionResult {
  content: string;
  toolCalls: AiToolCall[];
  responseItems?: readonly Record<string, unknown>[];
}

export interface AiProvider {
  readonly id: string;
  readonly model: string;
  complete(request: AiCompletionRequest): Promise<string>;
  /**
   * Optional because some portable/local providers only expose text completion.
   * The assistant falls back to the deterministic analytics pipeline when this
   * capability is absent or rejected by an upstream model.
   */
  completeWithTools?(request: AiToolCompletionRequest): Promise<AiToolCompletionResult>;
}

export class AiProviderError extends Error {
  readonly provider: string;
  readonly status?: number;
  readonly upstreamCode?: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: {
      provider: string;
      status?: number;
      upstreamCode?: string;
      retryable?: boolean;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = "AiProviderError";
    this.provider = options.provider;
    this.status = options.status;
    this.upstreamCode = options.upstreamCode;
    this.retryable = options.retryable ?? false;
  }
}
