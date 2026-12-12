import type Database from "better-sqlite3";
import type { AnalyticsPresentation, KpiWidget } from "../analytics/presentation";
import type { AppRole } from "../security/authorization";
import { scopePresentation, isPnlIntent, canReadPnl } from "../security/analyticsAccess";
import { classifyAnalysisQuestion } from "../analytics/analysisQuestionRouter";
import { executeCalculationRecipe } from "../analytics/calculationRecipe";
import type { StoredConversationTurn } from "./conversationStore";
import { isCalculationExplanationQuestion } from "./conversationContext";
import { randomUUID } from "node:crypto";

const normalized = (value: string) => value.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ");
const mutation = /(?:مخفی|هاید|پاک|حذف|ویرایش|جایگزین|فیلتر)\s*(?:کن|بده)/;
const specificDomains = new Set(["ecommerce", "horeca", "receivables", "targets", "club", "basket", "pnl", "forecast"]);
const money = (value: number, unit: string) => `${value.toLocaleString("fa-IR", { maximumFractionDigits: unit === "percent" ? 2 : 0 })}${unit === "percent" ? "٪" : unit === "rial" ? " ریال" : " عدد"}`;

export function previousCalculation(message: string, history: readonly StoredConversationTurn[], role: AppRole) {
  if (!isCalculationExplanationQuestion(message) || (!canReadPnl(role) && isPnlIntent(message))) return null;
  const requested = classifyAnalysisQuestion(normalized(message)).domains.filter(domain => specificDomains.has(domain));
  const boundary = history.reduce((last, turn, index) => turn.role === "user" && mutation.test(normalized(turn.text)) ? index : last, -1);
  for (let i = history.length - 1; i > boundary; i--) {
    const turn = history[i];
    if (turn.role !== "assistant" || !turn.presentation) continue;
    const p = scopePresentation(turn.presentation, role);
    if (!p) continue;
    const question = p.executionRecipe?.question ?? history.slice(boundary + 1, i).reverse().find(item => item.role === "user")?.text ?? "";
    const domains = classifyAnalysisQuestion(normalized(`${p.title} ${p.queryContext?.filters.map(f => f.value).join(" ") ?? ""} ${question}`)).domains;
    if (requested.some(domain => !domains.includes(domain))) continue;
    return { presentation: p, question, dataVersion: turn.appliedContext?.dataVersion ?? p.appliedContext?.dataVersion };
  }
  return null;
}

/** Describe recorded definitions and actual operands, not an invented causal story. */
export function explainCalculation(presentation: AnalyticsPresentation, question: string, refreshed = false): AnalyticsPresentation {
  const p = structuredClone(presentation);
  p.id = `explanation-${randomUUID()}`;
  p.widgets = p.widgets.filter(widget => widget.type !== "table" || widget.title !== "اعداد پایه مقایسه");
  const kpis = p.widgets.filter((w): w is KpiWidget => w.type === "kpi");
  const named = kpis.filter(kpi => normalized(question).includes(normalized(kpi.title)));
  const selected = named[0] ?? kpis.find(kpi => /تعدادی|تعداد|مقدار/.test(question) ? kpi.unit === "count" : /درصد|نرخ|٪|%/.test(question) ? kpi.unit === "percent" || kpi.trendPct != null : true);
  const trend = p.widgets.find(widget => widget.type === "chart" && widget.chartType === "line" && widget.labels.length >= 2 && widget.labels.every(label => /^1[34]\d{2}\/\d{1,2}$/.test(label)));
  const lines = [`مبنای محاسبه «${p.title}»${refreshed ? " با داده تازه دوباره بررسی شد" : " از نتیجه ثبت‌شده همین گفتگو"}:`];
  if (selected) lines.push(`${selected.title}: ${money(selected.value, selected.unit)}.`);
  if (trend?.type === "chart") {
    const isGrowth = selected?.unit === "percent" && /growth|change|رشد|تغییر/.test(`${selected.metricId} ${selected.title}`);
    const series = trend.series.find(item => item.unit !== "percent" && (item.metricId === selected?.metricId || (isGrowth && item.metricId.split(".")[0] === selected?.metricId.split(".")[0]))) ?? (!selected && trend.series.length === 1 ? trend.series[0] : undefined);
    if (series && series.values.length === trend.labels.length) {
      const before = series.values.at(-2)!, after = series.values.at(-1)!;
      const rate = before === 0 ? null : (after - before) / Math.abs(before) * 100;
      lines.push(`دوره مبنا: ${trend.labels.at(-2)}.`, `مقدار دوره مبنا: ${money(before, series.unit)}.`, `دوره مقایسه: ${trend.labels.at(-1)}.`, `مقدار دوره مقایسه: ${money(after, series.unit)}.`);
      lines.push(rate === null ? "درصد تغییر تعریف نشده است، چون مقدار دوره مبنا صفر است." : `درصد تغییر: ${money(rate, "percent")}.`, "فرمول درصد تغییر: (مقدار دوره مقایسه − مقدار دوره مبنا) ÷ قدر مطلق مقدار دوره مبنا × صد.");
      const claim = question.replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/٫/g, ".").match(/(\d+(?:\.\d+)?)\s*(?:٪|%|درصد)/)?.[1];
      if (claim && rate !== null && Math.abs(Number(claim) - Math.abs(rate)) > 0.5) lines.push("درصد نقل‌شده در سؤال با این اعداد مبنا تطبیق ندارد؛ ملاک، درصد قابل‌تأییدِ بازمحاسبه‌شده بالاست، نه متن پاسخ قدیمی.");
      p.widgets.push({ type: "table", title: "اعداد پایه مقایسه", columns: [
        { key: "previousPeriod", label: "دوره مبنا", unit: "text" }, { key: "previous", label: "مقدار دوره مبنا", unit: series.unit },
        { key: "currentPeriod", label: "دوره مقایسه", unit: "text" }, { key: "current", label: "مقدار دوره مقایسه", unit: series.unit },
        { key: "rate", label: "درصد تغییر", unit: "percent" },
      ], rows: [{ previousPeriod: trend.labels.at(-2)!, previous: before, currentPeriod: trend.labels.at(-1)!, current: after, rate }] });
      lines.push("این تغییر عددی بین دو دوره ثبت‌شده است، نه اثبات علت تجاری افت یا رشد. برای تشخیص علت، شواهد محصول، تعداد، قیمت و کامل‌بودن دوره‌ها باید بررسی شوند.");
    }
  }
  lines.push(`بازه: ${p.appliedContext?.period || "بازه دقیق در نتیجه قبلی ثبت نشده است؛ از روی عنوان یا متن گفتگو دوره‌ای حدس نمی‌زنم"}.`, `فیلتر: ${p.appliedContext?.filters.join("، ") || p.queryContext?.filters.map(f => `${f.label}: ${f.value}`).join("، ") || "فیلتر اضافه‌ای در نتیجه ثبت نشده است"}.`);
  for (const item of p.explainability.evidence.slice(0, 3)) lines.push(`منبع «${item.label}»: ${item.source}. تعریف: ${item.definition}. فرمول: ${item.formula}.`);
  lines.push(...p.explainability.caveats.slice(0, 3));
  p.summary = lines.join("\n\n");
  return p;
}

export async function resolveCalculationExplanation(message: string, history: readonly StoredConversationTurn[], db: Database.Database, role: AppRole, dataVersion: string) {
  if (!isCalculationExplanationQuestion(message) || (!canReadPnl(role) && isPnlIntent(message))) return null;
  let previous = previousCalculation(message, history, role);
  let reconstructed = false;
  // Older conversations may predate presentation metadata. The human's prior
  // question can select a calculation, but the model's old text cannot supply values.
  if (!previous) {
    const requested = classifyAnalysisQuestion(message).domains.filter(domain => specificDomains.has(domain));
    for (const turn of [...history].reverse()) {
      if (turn.role !== "user") continue;
      if (mutation.test(normalized(turn.text))) break;
      if (isCalculationExplanationQuestion(turn.text)) continue;
      const domains = classifyAnalysisQuestion(turn.text).domains;
      if (!domains.length || requested.some(domain => !domains.includes(domain))) continue;
      if (!canReadPnl(role) && isPnlIntent(turn.text)) continue;
      try {
        const p = await executeCalculationRecipe({ kind: "semantic", question: turn.text }, db, role);
        if (p) { previous = { presentation: p, question: turn.text, dataVersion }; reconstructed = true; }
      } catch { /* No historic number may substitute for a failed reconstruction. */ }
      break;
    }
  }
  if (!previous) return null;
  let presentation = previous.presentation;
  const changed = previous.dataVersion !== dataVersion;
  if (changed) {
    // Missing version is untrusted for current numbers, too. Re-execute a validated recipe.
    const recipe = presentation.executionRecipe ?? { kind: "semantic" as const, question: previous.question };
    let replayed: AnalyticsPresentation | null = null;
    try { replayed = await executeCalculationRecipe(recipe, db, role); } catch { /* Report the unavailable replay, never reuse stale numbers. */ }
    if (!replayed) return { reply: "نتیجه قبلی مربوط به نسخه دیگری از داده است و روش آن با داده فعلی قابل بازاجرا نبود؛ عدد قدیمی را به‌عنوان وضعیت فعلی تکرار نمی‌کنم. همان شاخص و دوره قبلی را دوباره محاسبه کنید تا مبنای تازه را توضیح بدهم.", presentation: undefined };
    presentation = replayed;
  }
  const explained = explainCalculation(presentation, message, changed || reconstructed);
  explained.appliedContext = { period: explained.appliedContext?.period ?? "بازه ثبت‌شده محاسبه", filters: explained.appliedContext?.filters ?? explained.queryContext?.filters.map(f => `${f.label}: ${f.value}`) ?? [], dataVersion };
  return { reply: explained.summary, presentation: explained };
}
