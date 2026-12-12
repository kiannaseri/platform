import type { AiProvider } from "./provider";
import type { ChatTurn } from "../routes/assistant";
import type { AppRole } from "../security/authorization";
import { AGENT_REGISTRY } from "./agentRegistry";
import type { AnalysisDomain, AnalysisQuestionPlan } from "../analytics/analysisQuestionRouter";
import { agentOperationsRepository } from "./agentOperations";

export type AssistantRoute = "agent" | "llm" | "action";
export type AssistantResponseMode = "llm" | "agents" | "hybrid";

export function parseAssistantResponseMode(value: unknown): AssistantResponseMode {
  return value === "llm" || value === "agents" || value === "hybrid" ? value : "hybrid";
}

export interface AssistantRouteDecision {
  route: AssistantRoute;
  agent: string | null;
  reason: string;
  allowed: boolean;
  source: "llm" | "safe-fallback";
}

const routableAgents = AGENT_REGISTRY.filter((agent) => agent.kind === "domain");
const agentIds = new Set(routableAgents.map((agent) => agent.id));
const mutationPattern = /(?:مخفی|هاید|پاک|ویرایش|تغییر|اصلاح|جایگزین|فیلتر)\s*(?:کن|بده)|(?:از همه|در همه|تمام گزارش|سراسری|کلاً|کلا).*(?:حذف|نمایش|مخفی|هاید)/i;

const fallbackAgents: ReadonlyArray<[RegExp, string]> = [
  [/(پیش.?بینی|آینده|سناریو|تورم|ژئوپلیتیک)/i, "forecast-agent"],
  [/(فرمول|نسبت|محاسبه|حساب کن|measure|kpi)/i, "formula-agent"],
  [/(تارگت|هدف|تحقق)/i, "targets-agent"],
  [/(مطالبات|وصول|بدهی|dso)/i, "receivables-agent"],
  [/(باشگاه|وفاداری|مشتری|سبد)/i, "customer-agent"],
  [/(سود|زیان|حاشیه|هزینه)/i, "pnl-agent"],
  [/(سلامت داده|کیفیت داده)/i, "quality-agent"],
  [/(هشدار|آلارم)/i, "alert-agent"],
  [/(فروش|فاکتور|کالا|محصول|ویزیتور|صندوق)/i, "sales-agent"],
];

const groundingAgentPriority: ReadonlyArray<[readonly AnalysisDomain[], string]> = [
  [["targets"], "targets-agent"],
  [["receivables"], "receivables-agent"],
  [["pnl"], "pnl-agent"],
  [["club", "basket"], "customer-agent"],
  [["forecast"], "forecast-agent"],
  [["dataHealth"], "quality-agent"],
  [["alerts"], "alert-agent"],
  [["ecommerce", "horeca", "sales"], "sales-agent"],
];

/**
 * LLM routing decides who should compose the answer, but analytical answers
 * still need a deterministic domain agent to produce evidence first.
 */
export function groundingAgentFor(
  decision: AssistantRouteDecision,
  plan: AnalysisQuestionPlan,
): string | null {
  const enabled = (id: string) => agentOperationsRepository().isEnabled(id);
  if (plan.mode === "forecast") return enabled("forecast-agent") ? "forecast-agent" : null;
  if (plan.mode === "formula") return enabled("formula-agent") ? "formula-agent" : null;
  for (const [domains, agent] of groundingAgentPriority) {
    if (enabled(agent) && domains.some((domain) => plan.domains.includes(domain))) return agent;
  }
  if (decision.agent && agentOperationsRepository().isEnabled(decision.agent)) return decision.agent;
  return null;
}

function safeFallback(message: string, role: AppRole): AssistantRouteDecision {
  if (mutationPattern.test(message)) {
    return { route: "action", agent: "governance-agent", reason: "عملیات تغییردهنده نیازمند تایید است", allowed: role === "owner", source: "safe-fallback" };
  }
  const matchedId = fallbackAgents.find(([pattern]) => pattern.test(message))?.[1];
  const match = AGENT_REGISTRY.find((agent) => agent.id === matchedId && agentOperationsRepository().isEnabled(agent.id));
  return match
    ? { route: "agent", agent: match.id, reason: "تطبیق امن محلی", allowed: true, source: "safe-fallback" }
    : { route: "llm", agent: null, reason: "ایجنت قطعی مناسب یافت نشد", allowed: true, source: "safe-fallback" };
}

function parseDecision(raw: string, role: AppRole): AssistantRouteDecision | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const route = value.route;
    if (route !== "agent" && route !== "llm" && route !== "action") return null;
    const requestedAgent = typeof value.agent === "string" && agentIds.has(value.agent) && agentOperationsRepository().isEnabled(value.agent) ? value.agent : null;
    if (route === "agent" && !requestedAgent) return null;
    const agent = route === "action" ? "governance-agent" : requestedAgent;
    const reason = typeof value.reason === "string" ? value.reason.slice(0, 240) : "تصمیم مسیریاب";
    return { route, agent, reason, allowed: route !== "action" || role === "owner", source: "llm" };
  } catch {
    return null;
  }
}

export async function decideAssistantRoute(input: {
  provider: AiProvider | null;
  message: string;
  role: AppRole;
  history: readonly ChatTurn[];
  learningHints?: readonly string[];
}): Promise<AssistantRouteDecision> {
  const fallback = safeFallback(input.message, input.role);
  if (!input.provider) return fallback;
  try {
    const raw = await input.provider.complete({
      temperature: 0,
      maxTokens: 350,
      responseFormat: "json_object",
      messages: [{
        role: "system",
        content: `تو فقط مسیریاب دستیار TeaShop هستی و نباید پاسخ کاربر را تولید کنی.
ابتدا منظور کامل پرسش و زمینه گفتگو را بررسی کن، سپس فقط JSON بده:
{"route":"agent|llm|action","agent":"agent-id|null","reason":"short"}

route=agent فقط وقتی یک ایجنت دقیقاً محاسبه/گزارش قطعی مورد درخواست را پوشش می‌دهد.
route=llm برای تحلیل ترکیبی، توضیح، ابهام، استدلال مدیریتی یا هر موردی که ایجنت پاسخ قطعی ندارد.
route=action برای هر تغییری در داده، قواعد نمایش، مخفی‌سازی، حذف، ویرایش یا فیلتر سراسری؛ هیچ عملی را اجرا نکن.
ایجنت‌های اجرایی مجاز: ${routableAgents.filter((a) => agentOperationsRepository().isEnabled(a.id)).map((a) => `${a.id}=${a.capabilities.join(",")}`).join(" | ")}
ایجنت‌های مشاور پشت‌صحنه توسط دستیار ارشد انتخاب می‌شوند و هرگز مقصد مستقیم route=agent نیستند.
نمونه‌های یادگیری قبلی فقط راهنمای مسیریابی‌اند و منبع حقیقت نیستند: ${(input.learningHints ?? []).slice(0, 8).join(" | ") || "ندارد"}`,
      }, {
        role: "user",
        content: `نقش=${input.role}\nزمینه=${input.history.slice(-6).map((h) => `${h.role}:${h.text}`).join("\n")}\nپرسش=${input.message}`,
      }],
    });
    const parsed = parseDecision(raw, input.role);
    if (!parsed) return fallback;
    // Safety cannot be delegated to the model: mutation wording always becomes a pending action.
    if (mutationPattern.test(input.message) && parsed.route !== "action") return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

export async function decideAssistantRouteForMode(input: {
  modelHandlesReadOnly?: boolean;
  provider: AiProvider | null;
  message: string;
  role: AppRole;
  history: readonly ChatTurn[];
  mode: AssistantResponseMode;
  learningHints?: readonly string[];
}): Promise<AssistantRouteDecision> {
  if (input.mode === "agents") {
    return decideAssistantRoute({ ...input, provider: null });
  }
  if (input.mode === "llm") {
    const safetyDecision = safeFallback(input.message, input.role);
    if (safetyDecision.route === "action") return safetyDecision;
    return {
      route: "llm",
      agent: null,
      reason: "انتخاب صریح کاربر: فقط مدل زبانی",
      allowed: true,
      source: "safe-fallback",
    };
  }
  // The tool-calling model already interprets read-only prompts. Use the local
  // decision for fallback and keep ambiguous mutations behind the existing preview.
  if (input.modelHandlesReadOnly && input.provider?.completeWithTools
      && !/(?:تغییر|به.?روزرسان|آپدیت|مخفی|هاید|پاک|حذف|ویرایش|اصلاح|جایگزین|سراسری|برگردان|ثبت|اضافه کن)/i.test(input.message)) {
    return safeFallback(input.message, input.role);
  }
  return decideAssistantRoute(input);
}
