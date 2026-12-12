// These account groups match the measures in the P&L Power BI statement.
export const STATEMENT_PAYROLL_ITEMS = new Set([
  "هزینه های حقوق و دستمزد مراکز توزیع و فروش", "هزینه بیمه سهم کارفرما مراکز توزیع و فروش",
  "مزایای پایان سال مراکز توزیع و فروش", "پاداش بهره وری مراکز توزیع و فروش",
  "هزینه های حقوق و دستمزد مراکز مالی و اداری", "هزینه بیمه سهم کارفرما مراکز مالی و اداری",
  "مزایای پایان سال مراکز مالی و اداری",
]);
export const STATEMENT_OTHER_EXPENSE_ITEMS = new Set([
  "سایر هزینه های مراکز توزیع و فروش", "هزینه اجاره مراکز توزیع و فروش",
  "سایر هزینه های مراکز مالی و اداری", "هزینه های مالی", "ذخیره مالیات",
]);
const list = (items: ReadonlySet<string>) => [...items].map(item => "'" + item.replaceAll("'", "''") + "'").join(",");
const payrollItems = "item IN (" + list(STATEMENT_PAYROLL_ITEMS) + ")";
const totalCostItems = "item_key='cogs' OR " + payrollItems + " OR item IN (" + list(STATEMENT_OTHER_EXPENSE_ITEMS) + ")";

export function isStatementPayroll(item: string): boolean {
  return STATEMENT_PAYROLL_ITEMS.has(item.replace(/[‌\s]+/g, " ").trim());
}

export function isStatementTotalCost(item: string, key: string): boolean {
  return key === "cogs" || isStatementPayroll(item) || STATEMENT_OTHER_EXPENSE_ITEMS.has(item.replace(/[‌\s]+/g, " ").trim());
}
export const PNL_SUMMARY_METRICS = [
  { id: "pnl.net_sales", label: "فروش خالص کلی", expression: "SUM(CASE WHEN item_key='net_sales' THEN amount_rial END)", unit: "rial", formula: "SUM(amount_rial WHERE item_key='net_sales')" },
  { id: "pnl.net_profit", label: "سود ویژه کلی", expression: "SUM(CASE WHEN item_key='net_profit' THEN amount_rial END)", unit: "rial", formula: "SUM(amount_rial WHERE item_key='net_profit')" },
  { id: "pnl.gross_profit", label: "سود ناخالص کلی", expression: "SUM(CASE WHEN item_key='gross_profit' THEN amount_rial END)", unit: "rial", formula: "SUM(amount_rial WHERE item_key='gross_profit')" },
  { id: "pnl.net_margin", label: "حاشیه سود ویژه کلی", expression: "SUM(CASE WHEN item_key='net_profit' THEN amount_rial END)*100.0/NULLIF(SUM(CASE WHEN item_key='net_sales' THEN amount_rial END),0)", unit: "percent", formula: "net_profit / net_sales × 100 from pnl_summary" },
  { id: "pnl.total_expenses", label: "هزینه‌های عملیاتی", expression: "ABS(SUM(CASE WHEN category='هزینه' THEN amount_rial END))", unit: "rial", formula: "ABS(SUM(amount_rial WHERE category='هزینه'))" },
  { id: "pnl.total_cost", label: "کل هزینه شامل بهای تمام‌شده", expression: "SUM(CASE WHEN " + totalCostItems + " THEN amount_rial END)", unit: "rial", formula: "بهای تمام‌شده + حقوق و مزایای تعریف‌شده + سایر هزینه‌های تعریف‌شده در Power BI" },
  { id: "pnl.payroll", label: "حقوق، بیمه و مزایا", expression: "SUM(CASE WHEN " + payrollItems + " THEN amount_rial END)", unit: "rial", formula: "جمع هفت قلم حقوق، بیمه، مزایا و پاداش در صورت کلی" },
  { id: "pnl.cogs", label: "بهای تمام‌شده", expression: "ABS(SUM(CASE WHEN item_key='cogs' THEN amount_rial END))", unit: "rial", formula: "ABS(SUM(amount_rial WHERE item_key='cogs'))" },
] as const;
export function isOverallPnlQuestion(question: string): boolean {
  return /سود|زیان|حاشیه|هزینه|حقوق|بهای تمام/.test(question) && /کلی|کل شرکت|کل سازمان|صورت سود/.test(question) && !/به تفکیک (?:محصول|کالا|بازاریاب|ویزیتور|مشتری|مرکز|شعبه)|هر محصول|هر بازاریاب|هر مشتری/.test(question);
}
export function summaryMetricId(id: string) { const mapped = id.replace(/^profit\./, "pnl."); return PNL_SUMMARY_METRICS.some(metric => metric.id === mapped) ? mapped : id; }
