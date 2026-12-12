/** Independent guard for clear constraints, not a substitute for language planning.
 * An omitted constraint must lead to plan repair, never a verified whole-company total.
 */
export function liveQueryCoverageIssues(question: string, plan: Record<string, unknown>): string[] {
  const text = question.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ");
  const issues: string[] = [];
  const filters = Array.isArray(plan.filters) ? plan.filters.filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object" && !Array.isArray(f))) : [];
  const exact = (column: string, value: string | number) => filters.some(f => f.column === column &&
    (f.operator === "eq" && String(f.value) === String(value) || f.operator === "in" && Array.isArray(f.value) && f.value.length === 1 && String(f.value[0]) === String(value)));
  const years = [...new Set(text.match(/\b1[34]\d{2}\b/g) ?? [])];
  const names = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const months = new Set(names.flatMap((name, i) => new RegExp(`(?:^|[\\s،؛])${name}(?=$|[\\s،؛؟?])`).test(text) ? [i + 1] : []));
  for (const match of text.matchAll(/\b1[34]\d{2}\/(\d{1,2})(?:\/\d{1,2})?/g)) months.add(Number(match[1]));
  // Multi-period tool chains are assessed separately; do not force every step
  // to use all periods. Single explicit periods may never be silently dropped.
  if (years.length === 1 && !exact("year_jalali", years[0])) issues.push("explicit-year-not-preserved");
  if (months.size === 1 && !exact("month_num", [...months][0])) issues.push("explicit-month-not-preserved");
  if (!months.size && /ماه (?:قبل|گذشته|پیش)/.test(text) && plan.relativePeriod !== "previous") issues.push("previous-period-not-preserved");
  if (!months.size && /این ماه|ماه جاری|آخرین ماه/.test(text) && plan.relativePeriod !== "latest") issues.push("latest-period-not-preserved");
  if (["sales_lines", "club_lines", "pnl_detail"].includes(String(plan.dataset))) {
    const channels = [[/ایکامرس|ای ?کامرس|e-?commerce/i, "e-commerce"], [/هورکا/, "هورکا"]] as const;
    const wanted = channels.filter(([pattern]) => pattern.test(text));
    if (wanted.length === 1 && !exact("center", wanted[0][1])) issues.push("requested-center-not-preserved");
  }
  return issues;
}
