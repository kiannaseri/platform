import { Router } from "express";
import { managementDataAvailable, managementDb } from "../db";
import { daysSince } from "../lib/jalali";
import { canReadPnl } from "../security/analyticsAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

export const alertsRouter = Router();

type Severity = "critical" | "warning" | "notice";
type Category = "receivables" | "sales" | "customers" | "margin" | "concentration" | "data";

interface Alert {
  id: string;
  category: Category;
  severity: Severity;
  title: string;
  description: string;
  metricValue: number;
  metricLabel: string;
  relatedEntity?: string;
}

const severityRank: Record<Severity, number> = { critical: 0, warning: 1, notice: 2 };

function emptyResponse() {
  return { generatedAt: new Date().toISOString(), alerts: [], summary: { critical: 0, warning: 0, notice: 0 } };
}

alertsRouter.get("/detail", (req: AuthedRequest, res) => {
  if (!managementDataAvailable()) {
    res.json({ invoices: [], monthlyTrend: [], receivableRows: [] });
    return;
  }
  const category = String(req.query.category ?? "");
  if (category === "margin" && !canReadPnl(req.user!.role)) return res.status(403).json({ error: "برای این گزارش دسترسی کافی ندارید" });
  const entity = String(req.query.entity ?? "");
  if (!entity) {
    res.status(400).json({ error: "entity لازم است" });
    return;
  }
  const db = managementDb();
  const useEmployee = category === "sales";
  const salesColumn = useEmployee ? "employee" : "customer_name";
  const invoices = db.prepare(
    `SELECT invoice_no, invoice_date_jalali, product_name AS item_name,
            net_amount, center AS sales_center
     FROM sales_lines WHERE ${salesColumn} = @entity
     ORDER BY invoice_date_jalali DESC LIMIT 15`
  ).all({ entity });
  const monthlyTrend = db.prepare(
    `SELECT printf('%04d/%02d', year_jalali, month_num) AS ym, SUM(net_amount) AS amount
     FROM sales_lines WHERE ${salesColumn} = @entity
     GROUP BY year_jalali, month_num ORDER BY year_jalali DESC, month_num DESC LIMIT 12`
  ).all({ entity }).reverse();
  const receivableRows = db.prepare(
    `SELECT invoice_no, invoice_date_jalali, invoice_net_amount, amount_paid,
            amount_unpaid, invoice_kind
     FROM receivables WHERE ${useEmployee ? "visitor" : "customer_name"} = @entity
     ORDER BY invoice_date_jalali DESC LIMIT 15`
  ).all({ entity });
  res.json({ invoices, monthlyTrend, receivableRows });
});

alertsRouter.get("/", (req: AuthedRequest, res) => {
  if (!managementDataAvailable()) {
    res.json(emptyResponse());
    return;
  }
  const db = managementDb();
  const alerts: Alert[] = [];

  const totalUnpaid = Number((db.prepare("SELECT COALESCE(SUM(amount_unpaid),0) AS value FROM receivables").get() as { value: number }).value);
  const riskyDebtors = db.prepare(
    `SELECT COALESCE(customer_code, customer_name) AS code, customer_name,
            SUM(amount_unpaid) AS unpaid, MAX(debt_age_days) AS max_age
     FROM receivables WHERE amount_unpaid > 0 AND debt_age_days > 90
     GROUP BY COALESCE(customer_code, customer_name), customer_name
     ORDER BY unpaid DESC LIMIT 8`
  ).all() as { code: string; customer_name: string; unpaid: number; max_age: number }[];
  for (const debtor of riskyDebtors) {
    const share = totalUnpaid > 0 ? (debtor.unpaid / totalUnpaid) * 100 : 0;
    alerts.push({
      id: `recv-${debtor.code}`,
      category: "receivables",
      severity: share >= 5 || debtor.max_age >= 180 ? "critical" : share >= 2 ? "warning" : "notice",
      title: `مطالبه پرریسک: ${debtor.customer_name}`,
      description: `${share.toFixed(1)}٪ از کل مانده پرداخت‌نشده، با حداکثر سن ${Math.round(debtor.max_age)} روز، مربوط به این مشتری است.`,
      metricValue: debtor.unpaid,
      metricLabel: "مانده بیش از ۹۰ روز (ریال)",
      relatedEntity: debtor.customer_name,
    });
  }

  const topCustomers = db.prepare(
    `SELECT COALESCE(customer_code, customer_name) AS code, MAX(customer_name) AS name,
            SUM(net_amount) AS total, MAX(invoice_date_jalali) AS last_date
     FROM sales_lines GROUP BY COALESCE(customer_code, customer_name)
     ORDER BY total DESC LIMIT 30`
  ).all() as { code: string; name: string; total: number; last_date: string }[];
  for (const customer of topCustomers) {
    const days = daysSince(customer.last_date);
    if (days !== null && days > 60) alerts.push({
      id: `customer-${customer.code}`,
      category: "customers",
      severity: days > 120 ? "critical" : "warning",
      title: `مشتری کلیدی غیرفعال: ${customer.name}`,
      description: `این مشتری در میان ۳۰ مشتری برتر فروش است اما ${days} روز از آخرین خرید او گذشته است.`,
      metricValue: days,
      metricLabel: "روز از آخرین خرید",
      relatedEntity: customer.name,
    });
  }

  const periods = db.prepare(
    `SELECT year_jalali AS year, month_num AS month
     FROM sales_lines GROUP BY year_jalali, month_num ORDER BY year_jalali DESC, month_num DESC LIMIT 2`
  ).all() as { year: number; month: number }[];
  if (periods.length === 2) {
    const [latest, previous] = periods;
    const employeeRows = db.prepare(
      `SELECT employee,
              SUM(CASE WHEN year_jalali=@ly AND month_num=@lm THEN net_amount ELSE 0 END) AS current_amount,
              SUM(CASE WHEN year_jalali=@py AND month_num=@pm THEN net_amount ELSE 0 END) AS previous_amount
       FROM sales_lines WHERE employee IS NOT NULL AND TRIM(employee) <> ''
       GROUP BY employee`
    ).all({ ly: latest.year, lm: latest.month, py: previous.year, pm: previous.month }) as
      { employee: string; current_amount: number; previous_amount: number }[];
    for (const row of employeeRows) {
      if (row.previous_amount <= 0) continue;
      const growth = ((row.current_amount - row.previous_amount) / row.previous_amount) * 100;
      if (growth < -25) alerts.push({
        id: `sales-${row.employee}`,
        category: "sales",
        severity: growth < -50 ? "critical" : "warning",
        title: `افت فروش: ${row.employee}`,
        description: `فروش این همکار در آخرین ماه ثبت‌شده نسبت به ماه قبل ${Math.abs(growth).toFixed(1)}٪ کاهش داشته است.`,
        metricValue: growth,
        metricLabel: "درصد تغییر فروش",
        relatedEntity: row.employee,
      });
    }
  }

  const lossProducts = canReadPnl(req.user!.role) ? db.prepare(
    `SELECT product_name, SUM(net_profit) AS profit, SUM(net_sales) AS sales
     FROM pnl_detail GROUP BY product_name HAVING SUM(net_profit) < 0
     ORDER BY profit ASC LIMIT 5`
  ).all() as { product_name: string; profit: number; sales: number }[] : [];
  for (const row of lossProducts) alerts.push({
    id: `margin-${row.product_name}`,
    category: "margin",
    severity: Math.abs(row.profit) > Math.abs(row.sales) * 0.05 ? "critical" : "warning",
    title: `محصول زیان‌ده: ${row.product_name}`,
    description: "سود خالص تجمیعی این محصول در داده سود و زیان منفی است و نیاز به بازبینی قیمت، تخفیف یا بهای تمام‌شده دارد.",
    metricValue: row.profit,
    metricLabel: "سود خالص (ریال)",
  });

  const salesTotal = Number((db.prepare("SELECT COALESCE(SUM(net_amount),0) AS value FROM sales_lines").get() as { value: number }).value);
  const top5Sales = topCustomers.slice(0, 5).reduce((sum, row) => sum + row.total, 0);
  const top5Share = salesTotal > 0 ? (top5Sales / salesTotal) * 100 : 0;
  if (top5Share >= 35) alerts.push({
    id: "concentration-top5",
    category: "concentration",
    severity: top5Share >= 50 ? "critical" : "warning",
    title: "وابستگی بالا به مشتریان برتر",
    description: "تمرکز بخش بزرگی از فروش روی پنج مشتری، ریسک افت ناگهانی درآمد را افزایش می‌دهد.",
    metricValue: top5Share,
    metricLabel: "درصد سهم ۵ مشتری برتر",
  });

  const missingIdentity = db.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN customer_name IS NULL OR TRIM(customer_name)='' OR product_name IS NULL OR TRIM(product_name)='' THEN 1 ELSE 0 END) AS missing
     FROM sales_lines`
  ).get() as { total: number; missing: number };
  const missingPct = missingIdentity.total > 0 ? (missingIdentity.missing / missingIdentity.total) * 100 : 0;
  if (missingPct > 0.5) alerts.push({
    id: "data-missing-identities",
    category: "data",
    severity: missingPct > 5 ? "critical" : "warning",
    title: "نقص شناسه در داده فروش",
    description: "بخشی از ردیف‌های فروش فاقد نام مشتری یا محصول هستند و می‌توانند تحلیل‌های تفکیکی را منحرف کنند.",
    metricValue: missingPct,
    metricLabel: "درصد ردیف ناقص",
  });

  alerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  res.json({
    generatedAt: new Date().toISOString(),
    alerts,
    summary: {
      critical: alerts.filter((a) => a.severity === "critical").length,
      warning: alerts.filter((a) => a.severity === "warning").length,
      notice: alerts.filter((a) => a.severity === "notice").length,
    },
  });
});
