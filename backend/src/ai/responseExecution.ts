export interface ResponseExecution {
  kind: "model" | "model-with-tools" | "deterministic" | "control";
  tools: string[];
  fallbackReason?: string;
  verified?: boolean;
}
export function responseExecution(response: { execution?: ResponseExecution; assistantTrace?: { tools?: string[]; narrated?: boolean; fallbackReason?: string; verified?: boolean }; presentation?: unknown }, _mode: string): ResponseExecution {
  if (response.execution) return response.execution;
  const trace = response.assistantTrace;
  if (trace) return { kind: trace.narrated ? (trace.tools?.length ? "model-with-tools" : "model") : "deterministic", tools: trace.tools ?? [], fallbackReason: trace.fallbackReason, verified: trace.verified };
  return { kind: response.presentation ? "deterministic" : "control", tools: [] };
}
