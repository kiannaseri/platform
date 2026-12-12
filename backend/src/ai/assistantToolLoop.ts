import type { AnalyticsPresentation } from "../analytics/presentation";
import { combineCalculationResults } from "../analytics/calculationRecipe";
import type { AppRole } from "../security/authorization";
import type { AiMessage, AiProvider, AiToolDefinition } from "./provider";
import { verifyNumericClaims, verifyPresentationClaims } from "./numericVerifier";
import { executiveAdvisorInstruction } from "./executiveAdvisor";
import { isForecastAnalysisQuestion } from "../analytics/forecastQuestionAgent";

export interface AssistantToolExecution {
  content: string;
  presentation?: AnalyticsPresentation;
  deterministicReply?: string;
  state?: Record<string, unknown>;
  clarification?: string;
  externalEvidence?: string;
}

export interface ExecutableAssistantTool {
  definition: AiToolDefinition;
  execute(argumentsJson: string): Promise<AssistantToolExecution>;
}

export interface AssistantToolLoopTrace {
  narrated?: boolean;
  iterations: number;
  tools: string[];
  verified: boolean;
  fallbackReason?: string;
}

export interface AssistantToolLoopResult {
  reply: string;
  presentation?: AnalyticsPresentation;
  trace: AssistantToolLoopTrace;
  statePatch: Record<string, unknown>;
}

export interface AssistantToolLoopInput {
  provider: AiProvider;
  message: string;
  history: readonly { role: "user" | "assistant"; text: string }[];
  role: AppRole;
  currentPath?: string;
  conversationState?: Record<string, unknown> | null;
  tools: readonly ExecutableAssistantTool[];
  maxIterations?: number;
  budgetMs?: number;
  onProgress?: (stage: string) => void;
  governanceContext?: string;
  pageContext?: import("./pageContext").PageCalculationContext;
}

const DATA_QUESTION = /(فروش|فاکتور|مشتری|محصول|کالا|گروه|مرکز|فروشگاه|شعبه|ویزیتور|بازاریاب|صندوق|مطالبات|وصول|بدهی|تارگت|هدف|سود|زیان|حاشیه|هزینه|باشگاه|سبد|ایکامرس|هورکا|گزارش|داده|محاسبه|مقایسه|رتبه|روند|ماه|سال|چقدر|چند|نرخ|درصد|میانگین|جمع)/i;

function systemInstruction(role: AppRole, currentPath?: string, state?: Record<string, unknown> | null): string {
  return `تو هماهنگ‌کننده هوشمند TeaShop هستی. ابتدا منظور کامل کاربر و زمینه گفتگو را بفهم.
برای هر ادعای عددی، رتبه‌بندی، مقایسه، محاسبه یا واقعیت موجود در گزارش حتماً از یک یا چند ابزار استفاده کن؛ از حافظه خودت عدد نساز.
در شروع بررسی منبع جدید یا وقتی شاخص در کاتالوگ ثابت پیدا نشد، inspect_data_inventory را بخوان: ستون‌ها، دوره‌ها و اقلام صورت مالی از نسخه فعال هستند. برای ترکیب دلخواهِ ستون‌های موجود از query_dataset استفاده کن؛ نداشتن Measure آماده به معنی نبود داده نیست. قبل از ادعای نبود فایل یا دوره، inventory و فیلتر واقعی را بررسی کن. اگر ستون Excel وارد مدل نشده، همین محدودیت مشخص را بگو و عدد نساز. هشدار ناسازگاری منبع را هنگام تحلیل همان منبع صریح بگو.
پرسش را به شاخص، بُعد، دوره، فیلتر و خروجی‌های درخواستی تجزیه کن. قبل از پاسخ، پوشش تک‌تک این موارد را با خروجی ابزار تطبیق بده؛ گزارش عمومی جای پاسخ دقیق نیست. شکست ابزار یا برنامه نامعتبر به معنی نبود داده نیست. در این حالت تعریف شاخص و ابزار را اصلاح کن. اگر ابهام واقعی باقی ماند از clarify_request استفاده کن.
می‌توانی در چند مرحله ابزارهای مختلف را صدا بزنی و خروجی یک ابزار را مبنای ابزار بعدی قرار بدهی.
برای پرسش‌های پیگیری مانند «چطور حساب کردی»، «منبعش چیه» یا «بیشتر بازش کن» از explain_previous_calculation برای بازیابی شواهد همین گفتگو استفاده کن؛ متن پاسخ قبلی یا حافظه مدل به‌تنهایی شاهد عددی نیست.
اگر ابهام نتیجه را عوض می‌کند، فقط یک سؤال روشن‌کننده کوتاه بپرس. برای گفتگوی عادی یا توضیح غیرعددی مستقیم پاسخ بده.
عددهای ریالی و تعدادی را کامل، بدون bn/میلیارد و بدون اعشار بنویس؛ درصد را حداکثر با دو رقم اعشار بنویس.
نقش کاربر=${role}. محدودیت نقش قطعی است و هرگز نباید با استنتاج یا ابزار دور زده شود.
صفحه فعلی=${currentPath ?? "نامشخص"}
وضعیت ساختاریافته گفتگو=${JSON.stringify(state ?? {})}`;
}

export async function runAssistantToolLoop(input: AssistantToolLoopInput): Promise<AssistantToolLoopResult | null> {
  if (!input.provider.completeWithTools || input.tools.length === 0) return null;
  const toolMap = new Map(input.tools.map((tool) => [tool.definition.name, tool]));
  const messages: AiMessage[] = [
    { role: "system", content: systemInstruction(input.role, input.currentPath, input.conversationState) + executiveAdvisorInstruction([]) + (input.governanceContext ?? "") + (input.pageContext ? `\nفیلترهای اعتبارسنجی‌شده صفحه=${JSON.stringify(input.pageContext)}. فقط اگر کاربر به همین صفحه/نمودار اشاره کرده، روی خواندن سرور اعمال شده‌اند. سؤال مستقل با دوره صریح از دامنه خودش استفاده می‌کند.` : "") },
    ...input.history.slice(-6).map((turn): AiMessage => ({ role: turn.role, content: turn.text.slice(0, turn.role === "user" ? 850 : 550) })),
    { role: "user", content: input.message },
  ];
  const toolResponses = new Map<string, AssistantToolExecution>();
  const authoritativeEvidence: string[] = [];
  const externalEvidence: string[] = [];
  const deterministicReplies: string[] = [];
  const presentations: AnalyticsPresentation[] = [];
  const statePatch: Record<string, unknown> = { lastQuestion: input.message, currentPath: input.currentPath ?? null };
  let presentation: AnalyticsPresentation | undefined;
  let clarification: string | undefined;
  let evidenceRepairUsed = false;
  let numericRepairUsed = false;
  const requiresForecast = isForecastAnalysisQuestion(input.message);
  let forecastCovered = !requiresForecast;
  const contextReference = /این|اون|همون|قبلی|کدوم|کدام|چرا|چطور/.test(input.message) && Boolean(input.conversationState?.lastPresentationId);
  const trace: AssistantToolLoopTrace = { iterations: 0, tools: [], verified: true };
  const complex = requiresForecast || /فرمول|سناریو|چندمرحله|همزمان|ترکیبی|همبستگی|گزارش جامع/.test(input.message);
  const maxIterations = Math.max(2, Math.min(input.maxIterations ?? (complex ? 5 : 4), 8));
  const deadline = Date.now() + Math.max(50, Math.min(input.budgetMs ?? 120000, 180000));
  const finish = (reply: string, narrated = false): AssistantToolLoopResult => {
    trace.narrated = narrated;
    const unique = [...new Map(presentations.map(item => [item.id, item])).values()];
    if (unique.length > 1) {
      presentation = combineCalculationResults(unique, input.message);
    }
    statePatch.lastTools = [...trace.tools];
    statePatch.lastPresentationId = presentation?.id ?? null;
    return { reply, presentation, trace, statePatch };
  };

  const definitions = input.tools.map((tool) => tool.definition);
  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    if (Date.now() >= deadline) { trace.fallbackReason = "request-budget-exhausted"; break; }
    input.onProgress?.("در حال بررسی سؤال و انتخاب ابزار محاسبه");
    trace.iterations = iteration;
    let completion;
    try { completion = await input.provider.completeWithTools({
      messages,
      tools: definitions,
      toolChoice: "auto",
      temperature: 0,
      maxTokens: numericRepairUsed || complex ? 2800 : 1600,
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    }); } catch (error) {
      // Do not discard successfully computed evidence when narration fails.
      if (!deterministicReplies.length) throw error;
      if (!forecastCovered) return null;
      trace.fallbackReason = "provider-failed-after-calculation";
      return finish(deterministicReplies.join("\n\n"));
    }
    if (!completion.toolCalls.length) {
      if (!completion.content.trim() && deterministicReplies.length) return forecastCovered ? finish(deterministicReplies.join("\n\n")) : null;
      const reply = completion.content.trim() || deterministicReplies.join("\n\n");
      if (!reply && !deterministicReplies.length && !clarification) return null;
      const claimsNumber = /[0-9۰-۹٠-٩]/.test(reply);
      const claimsMissingData = /داده.*(?:نیست|ندار|نبود)|(?:اطلاعات|گزارش).*در دسترس نیست/.test(reply);
      if ((DATA_QUESTION.test(input.message) || contextReference || claimsNumber || claimsMissingData) && (authoritativeEvidence.length === 0 && externalEvidence.length === 0 || !forecastCovered)) {
        if (clarification) return { reply: clarification, trace, statePatch };
        trace.fallbackReason = trace.tools.length === 0
          ? "data-question-without-tool"
          : "data-question-without-grounded-evidence";
        if (!evidenceRepairUsed && iteration < maxIterations) {
          evidenceRepairUsed = true;
          messages.push({ role: "assistant", content: reply, responseItems: completion.responseItems }, { role: "system", content: "پاسخ هنوز شاهد محاسباتی معتبر ندارد. نبود داده را ادعا نکن. سؤال و دوره/فیلتر آن را دوباره بررسی کن؛ از ابزارهای موجود استفاده کن. اگر ابهام واقعی است فقط clarify_request را فراخوانی کن." });
          continue;
        }
        return null;
      }
      if (authoritativeEvidence.length || externalEvidence.length) {
        input.onProgress?.("در حال تطبیق پاسخ با شخص، شاخص و داده محاسبه‌شده");
        const verification = presentations.length ? verifyPresentationClaims(reply, presentations, input.message, externalEvidence.join("\n")) : verifyNumericClaims(reply, [...authoritativeEvidence, ...externalEvidence].join("\n"));
        trace.verified = verification.ok;
        if (!verification.ok) {
          trace.fallbackReason = `unsupported-numeric-claims:${verification.unsupported.join(",")}`;
          if (!numericRepairUsed && iteration < maxIterations) {
            numericRepairUsed = true;
            messages.push({ role: "assistant", content: reply, responseItems: completion.responseItems }, { role: "system", content: "پاسخ با شاخص/موجودیت/واحد شواهد محاسبه‌شده تطبیق ندارد. تنها با همان شواهد، تمام بخش‌های سؤال را پاسخ بده و هیچ عدد یا رتبه جدید نساز." });
            continue;
          }
          const deterministic = deterministicReplies.join("\n\n");
          if (!deterministic) return null;
          return finish(deterministic);
        }
      }
      statePatch.lastTools = [...trace.tools];
      statePatch.lastPresentationId = presentation?.id ?? null;
      return finish(reply, true);
    }

    messages.push({ role: "assistant", content: completion.content, toolCalls: completion.toolCalls, responseItems: completion.responseItems });
    for (const [index, call] of completion.toolCalls.entries()) {
      if (Date.now() >= deadline) { trace.fallbackReason = "request-budget-exhausted"; break; }
      input.onProgress?.(call.name === "search_catalog" ? "در حال یافتن منبع و تعریف شاخص" : "در حال اجرای محاسبه روی داده‌های مجاز");
      const tool = toolMap.get(call.name);
      trace.tools.push(call.name);
      let execution: AssistantToolExecution;
      const signature = JSON.stringify([call.name, call.arguments]);
      const previous = toolResponses.get(signature);
      if (index >= 6) {
        execution = { content: JSON.stringify({ ok: false, error: "too-many-tools-in-one-step" }) };
      } else if (previous) {
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: previous.content });
        continue;
      } else if (!tool) {
        execution = { content: JSON.stringify({ ok: false, error: "unknown-tool" }) };
      } else {
        try {
          execution = await tool.execute(call.arguments);
        } catch (error) {
          execution = { content: JSON.stringify({ ok: false, error: error instanceof Error ? error.message.slice(0, 240) : "tool-failed" }) };
        }
      }
      // Catalog/page/external-context calls help interpret the request, but are not
      // proof that a business value exists. Only deterministic output may ground it.
      if (execution.deterministicReply || execution.presentation) {
        authoritativeEvidence.push(execution.content);
        if (call.name === "forecast_scenario") forecastCovered = true;
      }
      if (execution.externalEvidence) externalEvidence.push(execution.externalEvidence);
      if (execution.deterministicReply) deterministicReplies.push(execution.deterministicReply);
      if (execution.clarification) clarification = execution.clarification;
      if (execution.presentation) { presentation = execution.presentation; presentations.push(execution.presentation); }
      if (execution.state) Object.assign(statePatch, execution.state);
      const content = compactToolContent(execution.content);
      if (index < 6) toolResponses.set(signature, { content });
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content });
    }
  }
  trace.fallbackReason ??= "max-tool-iterations";
  const deterministic = deterministicReplies.join("\n\n");
  return deterministic && forecastCovered ? finish(deterministic) : clarification ? { reply: clarification, trace, statePatch } : null;
}

function compactToolContent(content: string): string {
  const limit = 9600;
  if (content.length <= limit) return content;
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    for (const key of ["rows", "contexts", "results", "catalog", "memories"]) {
      if (Array.isArray(data[key])) {
        data[key] = data[key].slice(0, 8);
        data.truncated = true;
      }
    }
    const compact = JSON.stringify(data);
    if (compact.length <= limit) return compact;
  } catch { /* Custom tools can return plain text. */ }
  return JSON.stringify({ truncated: true, excerpt: content.slice(0, 6500) });
}
