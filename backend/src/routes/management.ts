import { Router } from "express";
import { managementDb } from "../db";
import { growthPct, weightedAverage } from "../analytics/tshopManagement";
import { canReadPnl } from "../security/analyticsAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

export const managementRouter = Router();

interface Filters { years: number[]; months: number[] }
interface Period { year: number; month: number }

function numbers(value: unknown): number[] {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  return values.map(Number).filter((item) => Number.isInteger(item));
}

function filters(query: Record<string, unknown>): Filters {
  return { years: numbers(query.years), months: numbers(query.months) };
}

function whereFor(input: Filters, alias = ""): { sql: string; params: Record<string, number> } {
  const prefix = alias ? `${alias}.` : "";
  const clauses: string[] = [];
  const params: Record<string, number> = {};
  if (input.years.length) {
    const keys = input.years.map((year, index) => { params[`year${index}`] = year; return `@year${index}`; });
    clauses.push(`${prefix}year_jalali IN (${keys.join(",")})`);
  }
  if (input.months.length) {
    const keys = input.months.map((month, index) => { params[`month${index}`] = month; return `@month${index}`; });
    clauses.push(`${prefix}month_num IN (${keys.join(",")})`);
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

function addClause(where: string, clause: string): string {
  return where ? `${where} AND ${clause}` : `WHERE ${clause}`;
}

function previousPeriod(period: Period): Period {
  return period.month === 1 ? { year: period.year - 1, month: 12 } : { year: period.year, month: period.month - 1 };
}

function latestPeriod(table: string, input: Filters): Period | null {
  const db = managementDb();
  const { sql, params } = whereFor(input);
  const row = db.prepare(`SELECT year_jalali AS year, month_num AS month FROM ${table} ${sql} ORDER BY year_jalali DESC, month_num DESC LIMIT 1`).get(params) as Period | undefined;
  return row ?? null;
}

function periodSales(period: Period | null): { amount: number; qty: number } {
  if (!period) return { amount: 0, qty: 0 };
  const row = managementDb().prepare(`SELECT COALESCE(SUM(net_amount),0) AS amount, COALESCE(SUM(qty),0) AS qty
    FROM sales_lines WHERE year_jalali = ? AND month_num = ?`).get(period.year, period.month) as { amount: number; qty: number };
  return row;
}

function summaryValue(key: string, period: Period | null): number | null {
  if (!period) return null;
  const row = managementDb().prepare(`SELECT amount_rial AS value FROM pnl_summary
    WHERE item_key = ? AND year_jalali = ? AND month_num = ? LIMIT 1`).get(key, period.year, period.month) as { value: number } | undefined;
  return row?.value ?? null;
}

function expenseTotal(period: Period | null): number | null {
  if (!period) return null;
  const row = managementDb().prepare(`SELECT SUM(amount_rial) AS value FROM pnl_summary
    WHERE category = 'هزینه' AND year_jalali = ? AND month_num = ?`).get(period.year, period.month) as { value: number | null };
  return row.value ?? null;
}

function concentration(center: string, input: Filters): number | null {
  const { sql, params } = whereFor(input);
  const scoped = addClause(sql, "center = @center");
  const total = managementDb().prepare(`SELECT SUM(net_amount) AS value FROM sales_lines ${scoped}`).get({ ...params, center }) as { value: number | null };
  if (!total.value) return null;
  const top = managementDb().prepare(`SELECT SUM(value) AS value FROM (
    SELECT SUM(net_amount) AS value FROM sales_lines ${scoped}
    GROUP BY customer_code ORDER BY value DESC LIMIT 5)`).get({ ...params, center }) as { value: number | null };
  return ((top.value ?? 0) / total.value) * 100;
}

function targetPeriod(input: Filters): Period | null {
  const db = managementDb();
  const { sql, params } = whereFor(input);
  const row = db.prepare(`SELECT year_jalali AS year, month_num AS month FROM targets ${sql}
    ORDER BY year_jalali DESC, month_num DESC LIMIT 1`).get(params) as Period | undefined;
  return row ?? null;
}

interface ComboRow { name: string; netAmount: number; qty: number; invoiceCount: number; targetQty: number | null; achievementPct: number | null }

const VISITOR_NAMES = ["امیرعلی فیصل", "امیر محمد کمال روحانی", "سحر فنائی", "علیرضا ابراهیمی نصر آبادی"];
const CASHIER_NAMES = ["فریال قربانی", "کیانا شایان پژوه", "فاطمه مهرجویان", "زهرا زروندی", "فاطمه فروقی", "فائزه قرقچیان", "ماکان محمدجو"];

function combo(kind: "branch" | "visitor" | "cashier", period: Period | null): ComboRow[] {
  if (!period) return [];
  const db = managementDb();
  const source = "sales_lines";
  const entity = kind === "branch" ? "center" : "employee";
  const approvedNames = kind === "visitor" ? VISITOR_NAMES : kind === "cashier" ? CASHIER_NAMES : [];
  const roleFilter = approvedNames.length
    ? `AND employee IN (${approvedNames.map((_, index) => `@person${index}`).join(",")})`
    : "";
  const actualParams = Object.fromEntries(approvedNames.map((name, index) => [`person${index}`, name]));
  const actual = db.prepare(`SELECT ${entity} AS name, SUM(net_amount) AS netAmount, SUM(qty) AS qty,
    COUNT(DISTINCT invoice_key) AS invoiceCount FROM ${source}
    WHERE year_jalali = @year AND month_num = @month ${roleFilter}
    GROUP BY ${entity}`).all({ ...period, ...actualParams }) as { name: string; netAmount: number; qty: number; invoiceCount: number }[];
  const targets = db.prepare(`SELECT entity AS name, SUM(target_qty) AS targetQty FROM targets
    WHERE target_type = @kind AND year_jalali = @year AND month_num = @month GROUP BY entity`)
    .all({ ...period, kind }) as { name: string; targetQty: number }[];
  const targetMap = new Map(targets.map((row) => [row.name, row.targetQty]));
  return actual.map((row) => {
    const targetQty = targetMap.get(row.name) ?? null;
    return { ...row, targetQty, achievementPct: targetQty && targetQty > 0 ? (row.qty / targetQty) * 100 : null };
  }).sort((a, b) => (b.achievementPct ?? -1) - (a.achievementPct ?? -1));
}

managementRouter.get("/dashboard", (req: AuthedRequest, res) => {
  const db = managementDb();
  const selected = filters(req.query as Record<string, unknown>);
  const { sql: salesWhere, params: salesParams } = whereFor(selected);
  const salesTotals = db.prepare(`SELECT COALESCE(SUM(net_amount),0) AS amount, COALESCE(SUM(qty),0) AS qty,
    COUNT(DISTINCT CASE WHEN invoice_no <> '' THEN invoice_key END) AS invoices FROM sales_lines ${salesWhere}`).get(salesParams) as { amount: number; qty: number; invoices: number };
  const salesPeriod = latestPeriod("sales_lines", selected);
  const currentSales = periodSales(salesPeriod);
  const previousSales = periodSales(salesPeriod ? previousPeriod(salesPeriod) : null);

  const monthlySales = db.prepare(`SELECT year_jalali AS year, month_num AS month, SUM(net_amount) AS netAmount,
    SUM(qty) AS qty FROM sales_lines ${salesWhere} GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num`).all(salesParams);
  const centerShare = db.prepare(`SELECT center AS name, SUM(net_amount) AS netAmount, SUM(qty) AS qty
    FROM sales_lines ${salesWhere} GROUP BY center ORDER BY netAmount DESC`).all(salesParams);
  const topProducts = db.prepare(`SELECT product_name AS name, SUM(qty) AS value FROM sales_lines ${salesWhere}
    GROUP BY product_name HAVING value > 0 ORDER BY value DESC LIMIT 10`).all(salesParams);
  const productGroups = db.prepare(`SELECT product_group AS name, SUM(qty) AS value FROM sales_lines ${salesWhere}
    GROUP BY product_group HAVING value > 0 ORDER BY value DESC`).all(salesParams);

  const { sql: receivableWhere, params: receivableParams } = whereFor(selected);
  const receivableRows = db.prepare(`SELECT invoice_net_amount AS net, amount_paid AS paid, amount_unpaid AS unpaid,
    debt_age_days AS age FROM receivables ${receivableWhere}`).all(receivableParams) as { net: number; paid: number; unpaid: number; age: number }[];
  const totalInvoiced = receivableRows.reduce((sum, row) => sum + row.net, 0);
  const totalPaid = receivableRows.reduce((sum, row) => sum + row.paid, 0);
  const totalUnpaid = receivableRows.reduce((sum, row) => sum + row.unpaid, 0);
  const collectionRatePct = totalInvoiced > 0 ? (totalPaid / totalInvoiced) * 100 : null;
  const dsoDays = weightedAverage(receivableRows.map((row) => ({ value: row.age, weight: row.unpaid })));

  const pnlPeriod = latestPeriod("pnl_summary", selected);
  const previousPnlPeriod = pnlPeriod ? previousPeriod(pnlPeriod) : null;
  const netProfit = summaryValue("net_profit", pnlPeriod);
  const previousNetProfit = summaryValue("net_profit", previousPnlPeriod);
  const grossProfit = summaryValue("gross_profit", pnlPeriod);
  const expenses = expenseTotal(pnlPeriod);
  const previousExpenses = expenseTotal(previousPnlPeriod);
  const pnlMonthly = db.prepare(`SELECT year_jalali AS year, month_num AS month,
    MAX(CASE WHEN item_key='net_profit' THEN amount_rial END) AS netProfit,
    SUM(CASE WHEN category='هزینه' THEN amount_rial ELSE 0 END) AS expenses
    FROM pnl_summary ${whereFor(selected).sql} GROUP BY year_jalali, month_num ORDER BY year_jalali, month_num`).all(salesParams);

  const { sql: clubWhere, params: clubParams } = whereFor(selected);
  const repeatRows = db.prepare(`SELECT customer_code, COUNT(DISTINCT invoice_key) AS invoices FROM club_invoices ${clubWhere}
    GROUP BY customer_code`).all(clubParams) as { customer_code: string; invoices: number }[];
  const repeatPurchaseRatePct = repeatRows.length
    ? (repeatRows.filter((row) => row.invoices >= 2).length / repeatRows.length) * 100 : null;
  const clubPeriod = latestPeriod("club_invoices", selected);
  const previousClubPeriod = clubPeriod ? previousPeriod(clubPeriod) : null;
  const newCustomersFor = (period: Period | null) => period ? (db.prepare(`SELECT COUNT(*) AS count FROM (
    SELECT customer_code, MIN(year_jalali * 100 + month_num) AS firstPeriod FROM club_invoices GROUP BY customer_code
  ) WHERE firstPeriod = ?`).get(period.year * 100 + period.month) as { count: number }).count : 0;
  const newCustomers = newCustomersFor(clubPeriod);
  const previousNewCustomers = newCustomersFor(previousClubPeriod);

  const profitable = (role: "visitor" | "cashier") => {
    const { sql, params } = whereFor(selected);
    return db.prepare(`SELECT person AS name, SUM(net_profit) AS profit, SUM(net_sales) AS netSales
      FROM pnl_detail ${addClause(sql, "person_role = @role")} GROUP BY person ORDER BY profit DESC`).all({ ...params, role });
  };

  const periodForTargets = targetPeriod(selected);
  const branches = combo("branch", periodForTargets);
  const visitors = combo("visitor", periodForTargets);
  const cashiers = combo("cashier", periodForTargets);
  const horecaConcentrationPct = concentration("هورکا", selected);
  const retailConcentrationPct = concentration("ریتیل", selected);
  const salesGrowthPct = growthPct(currentSales.amount, previousSales.amount);
  const qtyGrowthPct = growthPct(currentSales.qty, previousSales.qty);
  const netProfitGrowthPct = netProfit !== null && previousNetProfit !== null ? growthPct(netProfit, previousNetProfit) : null;
  const expenseGrowthPct = expenses !== null && previousExpenses !== null ? growthPct(expenses, previousExpenses) : null;
  const customerGrowthPct = growthPct(newCustomers, previousNewCustomers);

  const alerts: { severity: "critical" | "warning" | "notice"; title: string; detail: string }[] = [];
  if (salesGrowthPct !== null && salesGrowthPct < -10) alerts.push({ severity: "critical", title: "افت فروش ماهانه", detail: `فروش آخرین ماه ${Math.abs(salesGrowthPct).toFixed(1)}٪ کمتر از ماه قبل است.` });
  if (collectionRatePct !== null && collectionRatePct < 70) alerts.push({ severity: "critical", title: "نرخ وصول پایین", detail: `نرخ وصول فعلی ${collectionRatePct.toFixed(1)}٪ است.` });
  if (dsoDays !== null && dsoDays > 30) alerts.push({ severity: "warning", title: "افزایش سن مطالبات", detail: `میانگین موزون سن مطالبات ${dsoDays.toLocaleString("fa-IR", { maximumFractionDigits: 0 })} روز است.` });
  if (netProfit !== null && netProfit < 0) alerts.push({ severity: "critical", title: "زیان خالص", detail: "نتیجه خالص آخرین ماه منفی است." });
  if ((horecaConcentrationPct ?? 0) > 40) alerts.push({ severity: "warning", title: "تمرکز مشتری در هورکا", detail: `${horecaConcentrationPct!.toFixed(1)}٪ فروش هورکا متعلق به پنج مشتری اول است.` });
  if ((retailConcentrationPct ?? 0) > 40) alerts.push({ severity: "warning", title: "تمرکز مشتری در ریتیل", detail: `${retailConcentrationPct!.toFixed(1)}٪ فروش ریتیل متعلق به پنج مشتری اول است.` });
  if (!cashiers.length) alerts.push({
    severity: "warning",
    title: "نبود دوره مشترک فروش و تارگت صندوق‌داران",
    detail: "فروش صندوق‌داران تا مرداد ۱۴۰۵ موجود است، اما تارگت‌ها از شهریور ۱۴۰۵ شروع می‌شوند؛ درصد تحقق تا زمان تکمیل داده قابل محاسبه نیست.",
  });
  if (!alerts.length) alerts.push({ severity: "notice", title: "هشدار بحرانی ثبت نشده", detail: "شاخص‌های اصلی در محدوده آستانه‌های مدیریتی قرار دارند." });

  const narrative = [
    salesGrowthPct === null ? "برای مقایسه فروش با ماه قبل داده کافی وجود ندارد." : `فروش آخرین ماه نسبت به ماه قبل ${Math.abs(salesGrowthPct).toFixed(1)}٪ ${salesGrowthPct >= 0 ? "رشد" : "کاهش"} داشته است.`,
    netProfitGrowthPct === null ? "روند سود خالص هنوز مقایسه‌پذیر نیست." : `سود خالص آخرین ماه نسبت به ماه قبل ${Math.abs(netProfitGrowthPct).toFixed(1)}٪ ${netProfitGrowthPct >= 0 ? "بهبود" : "افت"} داشته است.`,
    `نرخ وصول مطالبات ${collectionRatePct?.toLocaleString("fa-IR", { maximumFractionDigits: 2 }) ?? "—"}٪ و میانگین موزون سن مطالبات ${dsoDays?.toLocaleString("fa-IR", { maximumFractionDigits: 0 }) ?? "—"} روز است.`,
  ];

  const payload: any = {
    periods: { sales: salesPeriod, pnl: pnlPeriod, targets: periodForTargets }, narrative,
    headline: {
      salesAmount: salesTotals.amount, salesQty: salesTotals.qty, totalUnpaid, netProfit, expenses,
      salesGrowthPct, qtyGrowthPct, netProfitGrowthPct, expenseGrowthPct,
      salesSparkline: (monthlySales as { netAmount: number }[]).map((row) => row.netAmount),
      qtySparkline: (monthlySales as { qty: number }[]).map((row) => row.qty),
      netProfitSparkline: (pnlMonthly as { netProfit: number }[]).map((row) => row.netProfit),
      expenseSparkline: (pnlMonthly as { expenses: number }[]).map((row) => row.expenses),
    },
    kpis: {
      grossProfit, salesPerEmployee: salesTotals.amount / 13, collectionRatePct,
      aov: salesTotals.invoices > 0 ? salesTotals.amount / salesTotals.invoices : null,
      horecaConcentrationPct, retailConcentrationPct, dsoDays, customerGrowthPct, repeatPurchaseRatePct,
    },
    charts: { monthlySales, centerShare, branches, visitors, cashiers, topProducts, productGroups },
    rankings: { profitableVisitors: profitable("visitor"), targetVisitors: visitors, profitableCashiers: profitable("cashier"), targetCashiers: cashiers },
    alerts,
  };
  if (!canReadPnl(req.user!.role)) {
    delete payload.periods.pnl;
    delete payload.headline.netProfit;
    delete payload.headline.expenses;
    delete payload.headline.netProfitGrowthPct;
    delete payload.headline.expenseGrowthPct;
    delete payload.headline.netProfitSparkline;
    delete payload.headline.expenseSparkline;
    delete payload.kpis.grossProfit;
    delete payload.rankings.profitableVisitors;
    delete payload.rankings.profitableCashiers;
    payload.narrative = payload.narrative.filter((line: string) => !/(سود|زیان|حاشیه|هزینه)/u.test(line));
    payload.narrative.push(netProfit !== null && (netProfit < 0 || (previousNetProfit !== null && netProfit < previousNetProfit))
      ? "اولویت اقدام: رشد کم‌ریسک، کیفیت وصول، کنترل تخفیف و ترکیب فروش پایدار را مقدم کنید."
      : "اولویت اقدام: توسعه فروش را همراه با کیفیت وصول و پایداری ترکیب مشتریان پیش ببرید.");
    payload.alerts = payload.alerts.filter((item: { title: string; detail: string }) => !/(سود|زیان|حاشیه|هزینه)/u.test(`${item.title} ${item.detail}`));
  }
  res.json(payload);
});
