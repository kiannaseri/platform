export interface ConversationTurn { role: "user" | "assistant"; text: string }

const FOLLOW_UP = /(?:^|\s)(کدوما|کدام‌ها|کدامها|اونا|آنها|همونا|همین‌ها|اینها|اون|آن|همون|قبلی|بالایی|اولی|دومی|بعدی|مقایسه‌شون|بینشون|چرا|چطور)(?:\s|$|[؟?،])/i;
const REFERENTIAL = /(کدوما|کدام‌ها|کدامها|اونا|آنها|همونا|همین‌ها|اینها|اون|آن|همون|قبلی|بالایی|اولی|دومی|بعدی|مقایسه‌شون|بینشون)/i;
const DOMAIN = /(فروش|تارگت|ویزیتور|بازاریاب|صندوق|فروشگاه|مرکز فروش|محصول|کالا|گروه کالا|مشتری|مطالبات|وصول|باشگاه|وفاداری|سبد|ایکامرس|سود|زیان|هزینه|حقوق|انبار|موجودی|فاکتور|نقدینگی|بودجه)/i;
const MUTATION = /(?:مخفی|هاید|پاک|حذف|ویرایش|تغییر|اصلاح|جایگزین|فیلتر)\s*(?:کن|بده)|(?:در انتظار تأیید|تأیید و اجرا|تأیید تغییر داده)/i;

/** A request to substantiate an earlier result is not a new measurement request. */
export function isCalculationExplanationQuestion(message: string): boolean {
  const text = message.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ");
  if (MUTATION.test(text)) return false;
  return /بر\s*چه\s*اساس|بر\s*اساس\s*چی|بر\s*مبنای\s*چی|از\s*کجا\s*(?:آوردی|اوردی|گفتی|میگی|می گویی)|(?:فرمول|مبنا|منبع)(?:ش|اش| این| آن| اون)|(?:چطور|چگونه|چجوری).*(?:حساب|محاسبه|رسیدی)|(?:چرا|دلیل).*(?:گفتی|میگی|می گویی|این عدد|این درصد|این نتیجه|اینقدر)|(?:این|آن|اون)\s*(?:عدد|درصد|نتیجه).*از کجا/.test(text);
}

/** سؤال پیگیری را با چند نوبت مرتبط به یک درخواست مستقل و قابل محاسبه تبدیل می‌کند. */
export function resolveConversationalQuestion(message: string, history: readonly ConversationTurn[]): string {
  const current = message.trim();
  if (!current || history.length === 0) return current;
  // A question that names its own business subject is self-contained even when
  // it uses time/ranking wording such as «ماه قبل» or «به ترتیب». Treating
  // those phrases as follow-up markers polluted new questions with old turns.
  const hasExplicitDomain = DOMAIN.test(current);
  const hasReference = REFERENTIAL.test(current);
  const explainsCalculation = isCalculationExplanationQuestion(current);
  if (hasExplicitDomain && !hasReference && !explainsCalculation) return current;
  const isFollowUp = explainsCalculation || FOLLOW_UP.test(current) || (current.length < 90 && !hasExplicitDomain);
  if (!isFollowUp) return current;

  // A pending mutation is a separate state machine, not analytical context.
  // Never carry a hide/edit/delete request into a later analytical question.
  const lastMutationIndex = history.reduce(
    (last, turn, index) => turn.role === "user" && MUTATION.test(turn.text) ? index : last,
    -1,
  );
  const turns = history
    .slice(lastMutationIndex + 1)
    // Assistant prose is not a query plan. Its old percentages/periods/entities
    // used to trigger lexical planners and contaminate later calculations.
    // The model still gets full dialogue separately; provenance uses stored results.
    .filter((turn) => turn.role === "user")
    .filter((turn) => !MUTATION.test(turn.text))
    .filter((turn) => turn.text.trim());
  const lastIndependent = turns.reduce((last, turn, index) => DOMAIN.test(turn.text) && !REFERENTIAL.test(turn.text) && !isCalculationExplanationQuestion(turn.text) ? index : last, 0);
  const monthToken = /(^|[\s،؛])(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)(?=$|[\s،؛؟?])/g;
  const yearToken = /[1۱١][3۳٣4۴٤][0-9۰-۹٠-٩]{2}(?:\/[0-9۰-۹٠-٩]{1,2})?/g;
  const relativeToken = /(?:این|آخرین) ماه|ماه (?:قبل|پیش|گذشته|جاری)/g;
  const explicitTime = new RegExp(monthToken.source).test(current) || new RegExp(yearToken.source).test(current) || new RegExp(relativeToken.source).test(current);
  const context = turns.slice(lastIndependent).slice(-3)
    .map(turn => ({ ...turn, text: explicitTime ? turn.text.replace(monthToken, "$1").replace(yearToken, " ").replace(relativeToken, " ") : turn.text }))
    .map((turn) => `${turn.role === "user" ? "کاربر" : "دستیار"}: ${turn.text.trim()}`)
    .join("\n");
  return context ? `زمینه مکالمه مرتبط:\n${context}\nدرخواست پیگیری فعلی: ${current}` : current;
}
