import type Database from "better-sqlite3";
const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export function calculationTimeScope(question: string, db: Database.Database, table: "sales_lines" | "pnl_detail" | "receivables" | "pnl_summary" | "club_lines") {
  const text = question.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  const clauses: string[] = []; const params: Record<string, number> = {};
  const year = text.match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  if (year) { params.year = Number(year); clauses.push("year_jalali=@year"); }
  const months = MONTHS.flatMap((month, index) => new RegExp(`(?:^|[\\s،؛])${month}(?:$|[\\s،؛؟?])`).test(text) ? [index + 1] : []);
  const date = text.match(/\b1[34]\d{2}\/(\d{1,2})(?:\/\d{1,2})?/);
  if (date && Number(date[1]) >= 1 && Number(date[1]) <= 12 && !months.includes(Number(date[1]))) months.push(Number(date[1]));
  if (/ماه قبل|ماه گذشته|آخرین ماه|ماه جاری|این ماه/.test(text) && !months.length) {
    const latest = db.prepare(`SELECT year_jalali AS year,month_num AS month FROM ${table} ORDER BY year_jalali DESC,month_num DESC LIMIT 1`).get() as { year: number; month: number } | undefined;
    if (latest) { const previous = /ماه قبل|ماه گذشته/.test(text); params.year = previous && latest.month === 1 ? latest.year - 1 : latest.year; months.push(previous ? latest.month === 1 ? 12 : latest.month - 1 : latest.month); if (!clauses.length) clauses.push("year_jalali=@year"); }
  }
  if (months.length) clauses.push(`month_num IN (${months.map((month, index) => { params[`scopeMonth${index}`] = month; return `@scopeMonth${index}`; }).join(",")})`);
  return { clauses, params, context: { period: params.year ? `${params.year}/${months.length ? months.join("،") : "همه ماه‌ها"}` : months.length ? `ماه‌های ${months.join("،")} / همه سال‌ها` : "کل تاریخچه", filters: [] as string[] } };
}
