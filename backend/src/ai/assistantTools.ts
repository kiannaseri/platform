import type Database from "better-sqlite3";
import { planAndExecuteCompositeAnalysis } from "../analytics/aiCompositeAnalysisPlanner";
import { planAndExecuteDataQuestion } from "../analytics/aiDataQueryPlanner";
import { executeStoredFormulaPlan, planAndExecuteFormula } from "../analytics/aiFormulaPlanner";
import { tryBuildForecastAnalysis } from "../analytics/forecastQuestionAgent";
import { tryBuildPlatformAnalysis } from "../analytics/platformQuestionAgent";
import type { AnalyticsPresentation } from "../analytics/presentation";
import { searchSemanticCatalog } from "../analytics/assistantSemanticCatalog";
import { isProductEmployeeProfitQuestion, tryBuildSemanticCalculation } from "../analytics/semanticMeasureAgent";
import type { ExternalContext } from "../governance/governanceRepository";
import { canReadPnl, isPnlIntent, scopePresentation } from "../security/analyticsAccess";
import type { AppRole } from "../security/authorization";
import type { AiProvider, AiToolDefinition } from "./provider";
import type { AssistantToolExecution, ExecutableAssistantTool } from "./assistantToolLoop";
import { managementIntelligence, validExternalContexts, buildLiveMeetingBrief } from "../services/managementIntelligence";
import { readDataVersion } from "./analysisBootstrap";
import { resolveCalculationExplanation } from "./calculationExplanation";
import type { StoredConversationTurn } from "./conversationStore";
import { presentationEvidenceContext } from "../analytics/analysisQuestionRouter";
import { executeOperationalReport, isOverallPnlQuestion } from "../analytics/operationalReport";
import { liveDataInventory, queryLiveDataset } from "../analytics/liveDataQuery";
import { liveQueryCoverageIssues } from "./liveQueryCoverage";
import { tryBuildSalesPerformanceReport } from "../analytics/salesPerformanceReport";
import type { PageCalculationContext } from "./pageContext";
import { activeAccount, withAiAgent } from "./tokenBudget";
import { mayUseAgent } from "./userChatScope";
import { agentOperationsRepository } from "./agentOperations";
import { marketMonitor } from "../market/monitor";
import { watchTargets } from "../market/targets";
import { appDataDir } from "../runtimePaths";

const marketEvidence = marketMonitor(appDataDir);

export interface AssistantToolsOptions {
  db: Database.Database;
  provider: AiProvider;
  role: AppRole;
  originalQuestion: string;
  currentPath?: string;
  salesReportScope?: PageCalculationContext;
  externalContext?: readonly ExternalContext[];
  username?: string;
  conversationHistory?: readonly StoredConversationTurn[];
  allowedDatasets?: readonly string[];
}

function objectSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: "object", additionalProperties: false, properties, required };
}

function definition(name: string, description: string, parameters: Record<string, unknown>): AiToolDefinition {
  return { name, description, parameters };
}

function parseObject(argumentsJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(argumentsJson || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function requestedQuestion(argumentsJson: string, fallback: string): string {
  const value = parseObject(argumentsJson).question;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 4000) : fallback;
}

function presentationPayload(presentation: AnalyticsPresentation): string {
  return JSON.stringify({
    ok: true,
    ...JSON.parse(presentationEvidenceContext(presentation)),
    topic: presentation.topic,
    appliedContext: presentation.appliedContext,
    queryContext: presentation.queryContext,
  });
}

function safeResult(result: { reply: string; presentation: AnalyticsPresentation; measures?: string[]; dimension?: string | null } | null, role: AppRole): AssistantToolExecution {
  if (!result) return { content: JSON.stringify({ ok: false, error: "no-grounded-result", guidance: "این خطا نبودِ داده را ثابت نمی‌کند. با search_catalog تعریف شاخص را پیدا کن، پرسش دقیق را با ابزار دیگری اجرا کن یا فقط درباره ابهام مؤثر سؤال روشن‌کننده بپرس." }) };
  const presentation = scopePresentation(result.presentation, role);
  if (!presentation) return { content: JSON.stringify({ ok: false, error: "forbidden-by-role" }) };
  return {
    content: presentationPayload(presentation),
    presentation,
    deterministicReply: result.reply,
    state: {
      lastTopic: presentation.topic,
      lastMetricIds: result.measures ?? presentation.explainability.evidence.map((item) => item.metricId),
      lastDimension: result.dimension ?? null,
    },
  };
}

export function createAssistantTools(options: AssistantToolsOptions): ExecutableAssistantTool[] {
  const questionParameter = objectSchema({
    question: { type: "string", description: "پرسش کامل بازنویسی‌شده با شاخص، بُعد، دوره و فیلترهای لازم" },
  }, ["question"]);
  const planParameters = (description: string) => objectSchema({
    question: { type: "string", description: "پرسش کامل و همه قیود آن" },
    plan: { type: "object", description, additionalProperties: true },
  }, ["question"]);
  const tools: ExecutableAssistantTool[] = [
    {
      definition: definition("inspect_data_inventory", "فهرست زنده منابع منتشرشده، تعداد رکورد، ستون‌ها، دوره‌های واقعی، اقلام سود و زیان و grain هر جدول. قبل از ادعای نبود داده یا انتخاب منبع فایل جدید حتماً بررسی کن؛ این فهرست جای محاسبه عدد نیست.",objectSchema({})),
      async execute() {return {content:JSON.stringify(liveDataInventory(options.db,options.role,options.allowedDatasets))};},
    },
    {
      definition: definition("query_dataset", "پرس‌وجوی خواندنی عمومی روی ستون‌های موجود در inspect_data_inventory، حتی شاخصی که در کاتالوگ ثابت نیست. گروه‌بندی تا دو بعد، چند تجمیع، نسبت مجموع‌ها و میانگین وزنی؛ هیچ SQL یا کد آزاد نمی‌پذیرد. فیلتر نقش قطعی است. برای اقلام صورت کلی item_key را مشخص کن؛ snapshot امتیاز مشتری را در سطح ردیف کالا جمع نکن.",objectSchema({
        dataset:{type:'string'},title:{type:'string'},dimensions:{type:'array',items:{type:'string'},maxItems:2},
        measures:{type:'array',minItems:1,maxItems:8,items:objectSchema({alias:{type:'string'},operation:{type:'string',enum:['sum','avg','min','max','count','count_distinct','ratio','weighted_avg']},column:{type:'string'},denominator:{type:'string'},weight:{type:'string'},scale:{type:'number',enum:[1,100]},unit:{type:'string',enum:['rial','count','percent']}},['alias','operation'])},
        filters:{type:'array',maxItems:16,items:objectSchema({column:{type:'string'},operator:{type:'string',enum:['eq','ne','gt','gte','lt','lte','contains','in','not_in']},value:{anyOf:[{type:'string'},{type:'number'},{type:'array',items:{anyOf:[{type:'string'},{type:'number'}]}}]}},['column','operator','value'])},
        relativePeriod:{type:'string',enum:['latest','previous']},chart:{type:'string',enum:['line','bar','donut','none']},orderBy:objectSchema({field:{type:'string'},direction:{type:'string',enum:['asc','desc']}},['field','direction']),limit:{type:'integer',minimum:1,maximum:100},
      },['dataset','measures'])),
      async execute(argumentsJson) {
        try {
          const plan = parseObject(argumentsJson);
          const issues = liveQueryCoverageIssues(options.originalQuestion, plan);
          if (issues.length) return { content: JSON.stringify({ ok: false, error: "question-scope-not-preserved", issues, guidance: "داده وجود دارد اما برنامه دوره یا کانال صریح سؤال را حفظ نکرده است؛ فیلترها را اصلاح کن و دوباره محاسبه کن. عدد این برنامه شاهد معتبر نیست." }) };
          const result=queryLiveDataset(options.db,options.role,plan,options.allowedDatasets);return {content:JSON.stringify({...result,rows:result.rows.slice(0,20),returnedGroups:result.rows.length,truncated:result.rows.length>20,presentation:undefined,reply:undefined}),presentation:result.presentation,deterministicReply:result.reply};}
        catch(error){return {content:JSON.stringify({ok:false,error:error instanceof Error?error.message:'invalid-query',guidance:'این خطا اثبات نبود داده نیست؛ ابتدا inspect_data_inventory را بخوان و ستون، نقش، فیلتر یا محاسبه را اصلاح کن.'})};}
      },
    },
    {
      definition: definition("clarify_request", "فقط وقتی ابهام واقعی در شاخص، دوره یا فیلتر نتیجه را عوض می‌کند، یک سؤال روشن‌کننده مشخص بپرس. شکست ابزار به معنای نبود داده نیست و نباید ادعای فقدان داده کنی.", objectSchema({ question: { type: "string" } }, ["question"])),
      async execute(argumentsJson) {
        const question = parseObject(argumentsJson).question;
        return typeof question === "string" && question.trim()
          ? { content: JSON.stringify({ ok: true, kind: "clarification" }), clarification: question.trim().slice(0, 600) }
          : { content: JSON.stringify({ ok: false, error: "clarification-question-required" }) };
      },
    },
    {
      definition: definition("explain_previous_calculation", "برای سؤال پیگیری درباره مبنا، منبع، عدد، درصد یا فرمول پاسخ قبلی؛ نتیجه معتبر همین گفتگو را پیدا می‌کند و در صورت تغییر داده روش را دوباره اجرا می‌کند. متن قدیمی مدل شاهد عددی نیست.", questionParameter),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        const explanation = await resolveCalculationExplanation(`منبع این محاسبه چیست؟ ${question}`, options.conversationHistory ?? [], options.db, options.role, readDataVersion(options.db) ?? "");
        return explanation?.presentation ? safeResult({ reply: explanation.reply, presentation: explanation.presentation }, options.role) : { content: JSON.stringify({ ok: false, error: "no-current-calculation", clarification: explanation?.reply ?? "نتیجه معتبر مرتبطی در همین گفتگو پیدا نشد؛ شاخص یا پاسخ موردنظر را مشخص کنید." }) };
      },
    },
    {
      definition: definition(
        "search_catalog",
        "جستجوی فرهنگ داده، شاخص‌ها، ابعاد، منابع و صفحات TeaShop. وقتی اصطلاح کاربر مبهم، عامیانه یا غلط املایی است ابتدا از این ابزار استفاده کن.",
        objectSchema({ query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 20 } }, ["query"]),
      ),
      async execute(argumentsJson) {
        const args = parseObject(argumentsJson);
        const query = typeof args.query === "string" ? args.query : options.originalQuestion;
        const limit = Number.isFinite(Number(args.limit)) ? Number(args.limit) : 12;
        const results = searchSemanticCatalog(query, options.role, limit);
        return { content: JSON.stringify({ ok: true, results }) };
      },
    },
    {
      definition: definition(
        "analyze_business_data",
        "تحلیل چندمرحله‌ای شامل مقایسه دوره، نسبت، رشد، رتبه، شرط و امتیاز وزنی. در صورت اطمینان برنامه را بفرست تا بدون فراخوانی مدل دیگر اجرا شود.",
        planParameters("برنامه تحلیل ترکیبی تأییدشدهٔ موتور. وقتی ساختار را نمی‌دانی plan را حذف کن تا برنامه‌ریز تخصصی آماده کند."),
      ),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        if (!canReadPnl(options.role) && isPnlIntent(question)) return { content: JSON.stringify({ ok: false, error: "forbidden-by-role" }) };
        // A lexical match is not proof that an agent covered the complete request.
        // Keep the exact two-dimensional implementation, otherwise plan first.
        const exact = isProductEmployeeProfitQuestion(question) ? tryBuildSemanticCalculation(question, options.db) : null;
        const specialized = tryBuildSalesPerformanceReport(question, options.db, { path: options.currentPath, scope: options.salesReportScope })
          ?? (/باشگاه|وفادار|سبد خرید|وضعیت مشتریان هورکا/.test(question) || isOverallPnlQuestion(question) ? executeOperationalReport(question, options.db, options.role) : null);
        const proposed = parseObject(argumentsJson).plan;
        return safeResult(exact ?? specialized ?? await planAndExecuteCompositeAnalysis(question, options.db, options.provider, options.role,
          proposed && typeof proposed === "object" && !Array.isArray(proposed) ? proposed as Record<string, unknown> : undefined), options.role);
      },
    },
    {
      definition: definition(
        "query_business_data",
        "یک شاخص را با بُعد، دوره، فیلتر و رتبه‌بندی روی داده واقعی گزارش می‌گیرد؛ برای سؤال‌های دقیق تک‌مرحله‌ای مناسب است.",
        questionParameter,
      ),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        if (!canReadPnl(options.role) && isPnlIntent(question)) return { content: JSON.stringify({ ok: false, error: "forbidden-by-role" }) };
        const exact = isProductEmployeeProfitQuestion(question) ? tryBuildSemanticCalculation(question, options.db) : null;
        const performance = tryBuildSalesPerformanceReport(question, options.db, { path: options.currentPath, scope: options.salesReportScope });
        return safeResult(exact ?? performance ?? await planAndExecuteDataQuestion(question, options.db, options.provider, options.role), options.role);
      },
    },
    {
      definition: definition(
        "calculate_formula",
        "محاسبه یا ساخت KPI با جمع، تفریق، ضرب، تقسیم یا نسبت از شاخص‌های مجاز؛ هر عدد را سرور محاسبه می‌کند.",
        planParameters("درخت expression با گره‌های {type:metric,metricId}، {type:constant,value}، {type:operation,operator,left,right}. operator: add|subtract|multiply|divide. عنوان title، درصد percentage، بُعد dimension، نقش role، سال شمسی year و filters اختیاری‌اند. شاخص‌ها از search_catalog."),
      ),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        if (!canReadPnl(options.role) && isPnlIntent(question)) return { content: JSON.stringify({ ok: false, error: "forbidden-by-role" }) };
        const proposed = parseObject(argumentsJson).plan;
        const result = proposed && typeof proposed === "object" && !Array.isArray(proposed)
          ? executeStoredFormulaPlan(proposed as Record<string, unknown>, question, options.db, options.role)
          : await planAndExecuteFormula(question, options.db, options.provider, options.role);
        return safeResult(result, options.role);
      },
    },
    {
      definition: definition(
        "forecast_scenario",
        "پیش‌بینی و سناریوی آینده را با داده تاریخی موجود می‌سازد. زمینه بیرونی فقط در صورت وجود منبع تازه و تأییدشده قابل استفاده است.",
        questionParameter,
      ),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        return safeResult(tryBuildForecastAnalysis(question, options.db, { externalContext: options.externalContext }), options.role);
      },
    },
    {
      definition: definition(
        "get_operational_report",
        "گزارش قطعی آماده را بازیابی می‌کند، از جمله کارنامه امتیاز فروش و جذب مشتری جدید هورکا، هشدار، مطالبات و تحقق تارگت.",
        questionParameter,
      ),
      async execute(argumentsJson) {
        const question = requestedQuestion(argumentsJson, options.originalQuestion);
        if (!canReadPnl(options.role) && isPnlIntent(question)) return { content: JSON.stringify({ ok: false, error: "forbidden-by-role" }) };
        return safeResult(tryBuildSalesPerformanceReport(question, options.db, { path: options.currentPath, scope: options.salesReportScope })
          ?? executeOperationalReport(question, options.db, options.role), options.role);
      },
    },
    {
      definition: definition(
        "get_external_context",
        "زمینه بیرونی تازه و منبع‌دار مانند تورم، ریسک ارزی یا رخداد ژئوپلیتیک تأییدشده را می‌دهد. اگر خروجی خالی بود واقعیت روز نساز.",
        objectSchema({ query: { type: "string" } }),
      ),
      async execute(argumentsJson) {
        const args = parseObject(argumentsJson);
        const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const contexts = validExternalContexts(options.externalContext ?? [], options.role)
          .filter((item) => canReadPnl(options.role) || !isPnlIntent(`${item.key} ${item.title} ${item.summary}`))
          .filter((item) => !query || `${item.key} ${item.title} ${item.summary}`.toLowerCase().includes(query))
          .slice(0, 12)
          .map((item) => ({ key: item.key, title: item.title, summary: item.summary, effectiveAt: item.effectiveAt, expiresAt: item.expiresAt, confidence: item.confidence, sourceUrl: item.sourceUrl }));
        const content = JSON.stringify({ ok: true, evidenceType: "external-dated-source", contexts, caveat: contexts.length ? "واقعیت منبع بیرونی است، نه عدد محاسبه‌شده داخلی و نه اثبات علت تغییر فروش" : "زمینه تازه و قابل استناد موجود نیست" });
        return { content, ...(contexts.length ? { externalEvidence: content } : {}) };
      },
    },
    {
      definition: definition("prepare_meeting_brief", "گزارش آماده جلسه شامل خلاصه شواهد، نمودارهای ریالی و تعدادی، فرضیه‌ها، مسائل باز و اقدام‌های پیشنهادی را از داده فعال می‌سازد.", objectSchema({})),
      async execute() {
        const version = readDataVersion(options.db) ?? "";
        const repo = managementIntelligence();
        if (options.username && options.role === "owner") await repo.refresh(options.db, version);
        const report = buildLiveMeetingBrief(options.db, options.role, version, options.externalContext ?? [], options.username ? repo.decisions(options.username, options.role) : []);
        const evidence = [...new Map(report.presentations.flatMap((p) => p.explainability.evidence).map((item) => [item.metricId, item])).values()];
        const presentation: AnalyticsPresentation = { id: `meeting-${Date.now()}`, topic: "overview", title: report.title, summary: "گزارش جلسه از داده فعال ساخته شد؛ فرضیه‌ها و اقدامات پیشنهادی از واقعیت محاسبه‌شده جدا هستند.", generatedAt: report.generatedAt, sourceLabel: "منابع زنده گزارش جلسه", appliedContext: { period: "دوره‌های مشخص‌شده در هر منبع", filters: [], dataVersion: version }, widgets: report.presentations.flatMap((p) => p.widgets), explainability: { method: "deterministic-metrics", evidence, caveats: report.advice.caveats } };
        return { content: JSON.stringify({ ok: true, report }), presentation, deterministicReply: report.markdown };
      },
    },
    {
      definition: definition("get_management_memory", "ترجیحات، تجربه‌ها و روش‌های تأییدشده مدیر؛ این متن شاهد عددی نیست. برای عدد از replay_approved_method استفاده کن.", objectSchema({})),
      async execute() {
        return { content: JSON.stringify({ ok: true, computationalEvidence: false, memories: managementIntelligence().approvedMemory(options.role) }) };
      },
    },
    {
      definition: definition("replay_approved_method", "روش تأییدشده را روی دیتای فعال دوباره محاسبه می‌کند؛ پاسخ قدیمی یا عدد حافظه استفاده نمی‌شود.", objectSchema({ id: { type: "string" } }, ["id"])),
      async execute(argumentsJson) {
        const id = String(parseObject(argumentsJson).id ?? "");
        const presentation = await managementIntelligence().replayMethod(id, options.role, options.db);
        return safeResult(presentation ? { reply: presentation.summary, presentation } : null, options.role);
      },
    },
    {
      definition: definition(
        "get_page_context",
        "صفحه فعلی، گزارش‌های مرتبط، شاخص‌ها و منبع داده صفحه را برای پاسخ زمینه‌مند برمی‌گرداند.",
        objectSchema({ path: { type: "string" }, query: { type: "string" } }),
      ),
      async execute(argumentsJson) {
        const args = parseObject(argumentsJson);
        const path = typeof args.path === "string" ? args.path : options.currentPath ?? "";
        const query = typeof args.query === "string" ? args.query : `${path} ${options.originalQuestion}`;
        const catalog = searchSemanticCatalog(query, options.role, 16);
        return { content: JSON.stringify({ ok: true, currentPath: path || null, catalog }) };
      },
    },
  ];

  if (!options.allowedDatasets) tools.push({
    definition: definition("get_market_observations", "آخرین مشاهده ثبت‌شده بازار رقبا و تعامل مخاطبان را همراه تاریخ و منبع بخوان. امتیاز فروشگاه یا تعداد دیدگاه نشانه تعامل همان منبع است و سهم بازار را اثبات نمی‌کند.",
      objectSchema({ query: { type: "string" } })),
    async execute(args) {
      const term = String(parseObject(args).query ?? "").trim().toLowerCase();
      const names = new Map(watchTargets.map(target => [target.id, target.name]));
      const observed = marketEvidence.get().status().items
        .filter(item => item.audience || item.lastValid)
        .filter(item => !term || (item.id + " " + names.get(item.id)).toLowerCase().includes(term))
        .slice(0, 15).map(item => ({ name: names.get(item.id), sourceUrl: item.url,
          availability: item.lastValid?.status, priceObservedAt: item.lastValid?.checkedAt, priceRial: item.lastValid?.amount,
          audience: item.audience && { observedAt: item.audience.checkedAt, score: item.audience.score,
            ratings: item.audience.ratingCount, reviews: item.audience.reviewCount } }));
      const content = JSON.stringify({ observations: observed, limitation: "فقط شواهد مشاهده‌شده در منابع فهرست‌شده معتبرند." });
      return { content, ...(observed.length ? { externalEvidence: content } : {}) };
    },
  });
  const modelAgents: Readonly<Record<string, string>> = {
    analyze_business_data: "diagnostic-agent",
    query_business_data: "data-navigator-agent",
    calculate_formula: "formula-agent",
  };
  const account = activeAccount();
  return tools.flatMap((tool) => {
    const agent = modelAgents[tool.definition.name];
    if (!agent) return [tool];
    if (account && (!mayUseAgent(account, agent) || !agentOperationsRepository().isEnabled(agent))) return [];
    return [{ ...tool, execute: (input: string) => withAiAgent(agent, () => tool.execute(input)) }];
  });
}
