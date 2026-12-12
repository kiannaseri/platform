import type Database from "better-sqlite3";
import type { CommentAutomationInput } from "./commentAutomation";
import type { AiProvider } from "./provider";
import type { AnalyticsPresentation } from "../analytics/presentation";
import { executeCalculationRecipe } from "../analytics/calculationRecipe";
import { executeOperationalReport } from "../analytics/operationalReport";
import { scopePresentation } from "../security/analyticsAccess";
import { completeGroundedAnalysis } from "./groundedAnalysis";
import { verifyPresentationClaims } from "./numericVerifier";

export async function respondToGroundedComment(input: CommentAutomationInput, deps: { db: Database.Database; provider: AiProvider | null; presentation?: AnalyticsPresentation }): Promise<string> {
  if (/(حذف|مخفی|تغییر|ویرایش|اصلاح داده|فیلتر)/.test(input.text)) return "کامنت ثبت شد؛ هیچ داده یا نمایشی تغییر نکرد. تغییر داده فقط در دستیار و پس از تأیید صریح Owner اجرا می‌شود.";
  let evidence: AnalyticsPresentation | null = deps.presentation ? scopePresentation(deps.presentation, input.role) : null;
  if (evidence?.executionRecipe) evidence = await executeCalculationRecipe(evidence.executionRecipe, deps.db, input.role);
  if (!evidence && input.targetLabel) evidence = executeOperationalReport(input.targetLabel, deps.db, input.role)?.presentation ?? null;
  if (!evidence) return "کامنت ثبت شد، اما منبع محاسباتی این مورد به‌طور دقیق پیدا نشد؛ نام گزارش، شاخص و دوره را مشخص کنید. هیچ نتیجه یا ویرایشی بدون شاهد انجام نشد.";
  const question = `در گزارش «${input.targetLabel ?? evidence.title}» کامنت زیر را با شواهد همین گزارش بررسی کن. واقعیت، فرضیه و اقدام پیشنهادی را جدا کن. هیچ اقدامی را اجرا نکن:\n${input.text}`;
  if (!deps.provider) return `${evidence.summary}\n\nاین نتیجه با داده جاری محاسبه شد؛ برای استنتاج علت، شواهد بیشتری لازم است. هیچ تغییری اجرا نشد.`;
  try {
    const reply = await completeGroundedAnalysis({ provider: deps.provider, baseSystemInstruction: "فقط با شواهد اختصاصی این گزارش پاسخ بده. علت احتمالی را قطعی اعلام نکن. هیچ تغییر داده‌ای مجاز نیست.", role: input.role, message: question, history: [], evidence });
    return verifyPresentationClaims(reply, [evidence], question).ok ? reply : evidence.summary;
  } catch { return evidence.summary; }
}
