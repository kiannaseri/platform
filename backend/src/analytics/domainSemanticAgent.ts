import type Database from "better-sqlite3";
import type { AnalyticsPresentation, AnalyticsWidget, ChartWidget, TableWidget } from "./presentation";
import { classifyHorecaStatus, loyaltyTier, targetAttainmentStatus } from "./tshopInsights";
import { jalaliStrToJdn, previousYearMonth } from "../lib/jalali";
import { calculationTimeScope } from "./calculationScope";

type DomainDimension = "period" | "center" | "employee" | "product" | "customer" | "group" | null;

export interface DomainSemanticResult {
  reply: string;
  presentation: AnalyticsPresentation;
  measures: string[];
  dimension: DomainDimension;
}

function normalize(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

function requestedYear(text: string): number | null {
  const value = normalize(text).match(/\b(13\d{2}|14\d{2})\b/)?.[1];
  return value ? Number(value) : null;
}

function presentation(
  topic: AnalyticsPresentation["topic"],
  title: string,
  summary: string,
  sourceLabel: string,
  widgets: AnalyticsWidget[],
  evidence: AnalyticsPresentation["explainability"]["evidence"],
  caveats: string[] = [],
): AnalyticsPresentation {
  return {
    id: `domain-${Date.now()}`,
    topic,
    title,
    summary,
    generatedAt: new Date().toISOString(),
    sourceLabel,
    widgets,
    explainability: { method: "deterministic-metrics", evidence, caveats },
  };
}

function targetAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  if (!/(تارگت|تحقق هدف|هدف فروش)/.test(text)) return null;
  const role = /صندوق ?دار/.test(text) ? "cashier"
    : /ویزیتور|بازاریاب/.test(text) ? "visitor"
      : /ایکامرس|ای ?کامرس|e-commerce/.test(text) ? "ecommerce"
        : /فروشگاه|شعبه|مرکز فروش/.test(text) ? "branch" : null;
  const explicitYear = requestedYear(text);
  const latestSalesPeriod = db.prepare(`SELECT year_jalali AS year, month_num AS month
    FROM sales_lines WHERE year_jalali IS NOT NULL AND month_num IS NOT NULL
    ORDER BY year_jalali DESC, month_num DESC LIMIT 1`).get() as { year: number; month: number } | undefined;
  const monthNames = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const namedMonth = monthNames.findIndex((name) => text.includes(name));
  let requestedPeriod: { year: number; month: number } | null = null;
  if (latestSalesPeriod && /ماه (?:قبل|گذشته)/.test(text)) {
    requestedPeriod = previousYearMonth(latestSalesPeriod.year, latestSalesPeriod.month);
  } else if (latestSalesPeriod && /(?:این ماه|ماه جاری)/.test(text)) {
    requestedPeriod = latestSalesPeriod;
  } else if (namedMonth >= 0 && (explicitYear || latestSalesPeriod)) {
    requestedPeriod = { year: explicitYear ?? latestSalesPeriod!.year, month: namedMonth + 1 };
  }
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  if (role) { clauses.push("target_type = @role"); params.role = role; }
  if (requestedPeriod) {
    clauses.push("year_jalali = @year", "month_num = @month");
    params.year = requestedPeriod.year; params.month = requestedPeriod.month;
  } else if (explicitYear) {
    clauses.push("year_jalali = @year"); params.year = explicitYear;
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const targets = db.prepare(`
    SELECT target_type AS targetType, entity, product_group AS productGroup,
      year_jalali AS year, month_num AS month, target_qty AS targetQty, over_target_qty AS overTargetQty
    FROM targets ${where}
  `).all(params) as Array<{ targetType: "visitor" | "branch" | "cashier" | "ecommerce"; entity: string; productGroup: string; year: number; month: number; targetQty: number; overTargetQty: number }>;
  if (!targets.length) return null;

  const actualCache = new Map<string, number>();
  const actualFor = (target: typeof targets[number]) => {
    const key = [target.targetType, target.entity, target.productGroup, target.year, target.month].join("||");
    if (actualCache.has(key)) return actualCache.get(key)!;
    const dimension = target.targetType === "branch" ? "center" : "employee";
    const extra = target.targetType === "ecommerce" ? " AND center = 'e-commerce'" : "";
    const row = db.prepare(`
      SELECT COALESCE(SUM(qty),0) AS value FROM sales_lines
      WHERE ${dimension} = @entity AND product_group = @productGroup
        AND year_jalali = @year AND month_num = @month${extra}
    `).get(target) as { value: number };
    const value = Number(row.value ?? 0);
    actualCache.set(key, value);
    return value;
  };
  const rows = targets.map((target) => {
    const actualQty = actualFor(target);
    return {
      ...target,
      actualQty,
      attainmentPct: target.targetQty > 0 ? actualQty / target.targetQty * 100 : 0,
      gapQty: actualQty - target.targetQty,
      status: targetAttainmentStatus(actualQty, target.targetQty, target.overTargetQty),
    };
  });
  const grouped = new Map<string, { entity: string; actualQty: number; targetQty: number; overTargetQty: number }>();
  for (const row of rows) {
    const current = grouped.get(row.entity) ?? { entity: row.entity, actualQty: 0, targetQty: 0, overTargetQty: 0 };
    current.actualQty += row.actualQty;
    current.targetQty += row.targetQty;
    current.overTargetQty += row.overTargetQty;
    grouped.set(row.entity, current);
  }
  const byEntity = [...grouped.values()].map((row) => ({
    ...row,
    attainmentPct: row.targetQty > 0 ? row.actualQty / row.targetQty * 100 : 0,
    gapQty: row.actualQty - row.targetQty,
    status: targetAttainmentStatus(row.actualQty, row.targetQty, row.overTargetQty),
  })).sort((a, b) => b.attainmentPct - a.attainmentPct);
  const numberWords: Record<string, number> = {
    یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
  };
  const requestedTopToken = text.match(/(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|\d+)\s*(?:ویزیتور|بازاریاب|صندوق|فروشگاه|شعبه|مرکز فروش)/)?.[1];
  const requestedTop = Math.max(1, Math.min(requestedTopToken ? (numberWords[requestedTopToken] ?? Number(requestedTopToken)) : 10, 20));
  const displayedEntities = /(برتر|بهترین|رتبه)/.test(text) ? byEntity.slice(0, requestedTop) : byEntity;
  const actualQty = rows.reduce((sum, row) => sum + row.actualQty, 0);
  const targetQty = rows.reduce((sum, row) => sum + row.targetQty, 0);
  const attainmentPct = targetQty > 0 ? actualQty / targetQty * 100 : 0;
  const wantsEntity = /(هر|تفکیک|برتر|بهترین|رتبه)/.test(text) || Boolean(role);
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "targets.attainment", title: "درصد تحقق تارگت", value: attainmentPct, unit: "percent" },
    { type: "kpi", metricId: "targets.actual_qty", title: "عملکرد واقعی", value: actualQty, unit: "count" },
    { type: "kpi", metricId: "targets.target_qty", title: "تارگت", value: targetQty, unit: "count" },
  ];
  if (wantsEntity) {
    widgets.push({
      type: "chart", chartType: "bar", title: "تحقق تارگت به تفکیک مسئول",
      labels: displayedEntities.map((row) => row.entity),
      series: [{ metricId: "targets.attainment", name: "درصد تحقق", values: displayedEntities.map((row) => row.attainmentPct), unit: "percent" }],
    });
    widgets.push({
      type: "table", title: "جزئیات تحقق تارگت",
      columns: [
        { key: "entity", label: "مسئول", unit: "text" }, { key: "actualQty", label: "عملکرد", unit: "count" },
        { key: "targetQty", label: "تارگت", unit: "count" }, { key: "attainmentPct", label: "تحقق", unit: "percent" },
        { key: "gapQty", label: "فاصله", unit: "count" }, { key: "status", label: "وضعیت", unit: "text" },
      ],
      rows: displayedEntities,
    } satisfies TableWidget);
  }
  const ranking = wantsEntity
    ? displayedEntities.map((row, index) =>
      `${index + 1}) ${row.entity}: ${row.attainmentPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪ (${row.actualQty.toLocaleString("fa-IR")} از ${row.targetQty.toLocaleString("fa-IR")})`
    ).join("؛ ")
    : "";
  const periodLabel = requestedPeriod ? ` در ${monthNames[requestedPeriod.month - 1]} ${requestedPeriod.year.toLocaleString("fa-IR", { useGrouping: false })}` : "";
  const summary = `تحقق تارگت${periodLabel} ${attainmentPct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪ است؛ عملکرد ${actualQty.toLocaleString("fa-IR")} از هدف ${targetQty.toLocaleString("fa-IR")}.${ranking ? ` رتبه‌بندی: ${ranking}` : ""}`;
  const generatedAt = new Date().toISOString();
  return {
    reply: summary,
    measures: ["targets.attainment", "targets.actual_qty", "targets.target_qty"],
    dimension: wantsEntity ? "employee" : null,
    presentation: presentation("sales", "تحلیل تحقق تارگت", summary, "موتور قطعی تارگت TeaShop", widgets, [{
      metricId: "targets.attainment", label: "درصد تحقق تارگت", definition: "عملکرد تعدادی واقعی تقسیم بر تارگت تعدادی.",
      formula: "SUM(actual_qty) ÷ SUM(target_qty) × 100", source: "management.db / targets + sales_lines", asOf: generatedAt,
    }], ["عملکرد واقعی با همان منطق صفحه تارگت و بر اساس نوع تارگت، مسئول، گروه کالا و دوره هم‌تراز شده است."]),
  };
}

function clubAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  if (!/(باشگاه|lrfm|وفادار|امتیاز|اعتبار|گلدن|golden|سیلور|silver|برنز|bronze)/i.test(text)) return null;
  const scope = calculationTimeScope(message, db, "club_lines");
  const where = scope.clauses.length ? `WHERE ${scope.clauses.join(" AND ")}` : "";
  const params = scope.params;
  const lines = db.prepare(`
    SELECT customer_code AS customerCode, customer_name AS customerName, center, cashier,
      invoice_key AS invoiceKey, invoice_date_jalali AS date, product_name AS productName,
      qty, net_sales AS netSales, credit_earned AS creditEarned, credit_used AS creditUsed,
      points_earned AS pointsEarned, points_used AS pointsUsed, recency_days AS recencyDays,
      frequency, monetary_value AS monetaryValue, relationship_length_days AS relationshipLengthDays
    FROM club_lines ${where}
  `).all(params) as Array<Record<string, string | number>>;
  if (!lines.length) return null;
  const customers = new Map<string, { customerCode: string; customerName: string; date: string; invoices: Set<string>; centers: Set<string>; recencyDays: number; pointsEarned: number; pointsUsed: number; creditEarned: number; creditUsed: number; relationshipLengthDays: number; monetaryValue: number }>();
  for (const raw of lines) {
    const code = String(raw.customerCode);
    const date = String(raw.date);
    const current = customers.get(code);
    const latest = !current || date >= current.date;
    const value = current ?? { customerCode: code, customerName: String(raw.customerName), date, invoices: new Set<string>(), centers: new Set<string>(), recencyDays: 0, pointsEarned: 0, pointsUsed: 0, creditEarned: 0, creditUsed: 0, relationshipLengthDays: 0, monetaryValue: 0 };
    value.invoices.add(String(raw.invoiceKey));
    value.centers.add(String(raw.center));
    if (latest) {
      value.customerName = String(raw.customerName); value.date = date;
      value.recencyDays = Number(raw.recencyDays); value.pointsEarned = Number(raw.pointsEarned); value.pointsUsed = Number(raw.pointsUsed);
      value.creditEarned = Number(raw.creditEarned); value.creditUsed = Number(raw.creditUsed);
      value.relationshipLengthDays = Number(raw.relationshipLengthDays); value.monetaryValue = Number(raw.monetaryValue);
    }
    customers.set(code, value);
  }
  const members = [...customers.values()];
  const totalSales = lines.reduce((sum, row) => sum + Number(row.netSales), 0);
  const invoiceCount = new Set(lines.map((row) => String(row.invoiceKey))).size;
  const repeatPurchaseRatePct = members.length ? members.filter((row) => row.invoices.size >= 2).length / members.length * 100 : 0;
  const retentionRatePct = members.length ? members.filter((row) => row.recencyDays <= 60).length / members.length * 100 : 0;
  const goldenSharePct = members.length ? members.filter((row) => loyaltyTier(row.pointsEarned) === "Golden Tea").length / members.length * 100 : 0;
  const tierRows = ["Golden Tea", "Silver Tea", "Bronze Tea"].map((tier) => ({ tier, customers: members.filter((row) => loyaltyTier(row.pointsEarned) === tier).length }));
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "club.customers", title: "اعضای باشگاه", value: members.length, unit: "count" },
    { type: "kpi", metricId: "club.repeat_rate", title: "نرخ تکرار خرید", value: repeatPurchaseRatePct, unit: "percent" },
    { type: "kpi", metricId: "club.retention_rate", title: "نرخ نگهداشت", value: retentionRatePct, unit: "percent" },
    { type: "kpi", metricId: "club.golden_share", title: "سهم Golden Tea", value: goldenSharePct, unit: "percent" },
    { type: "kpi", metricId: "club.aov", title: "میانگین ارزش سفارش باشگاه", value: invoiceCount ? totalSales / invoiceCount : 0, unit: "rial" },
    { type: "chart", chartType: "donut", title: "اعضا به تفکیک رده وفاداری", labels: tierRows.map((row) => row.tier), series: [{ metricId: "club.customers_by_tier", name: "مشتری", values: tierRows.map((row) => row.customers), unit: "count" }] },
  ];
  const summary = `${members.length.toLocaleString("fa-IR")} عضو؛ نرخ تکرار خرید ${repeatPurchaseRatePct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪ و نرخ نگهداشت ${retentionRatePct.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪.`;
  const generatedAt = new Date().toISOString();
  return {
    reply: summary,
    measures: ["club.customers", "club.repeat_rate", "club.retention_rate", "club.golden_share", "club.aov"],
    dimension: null,
    presentation: { ...presentation("sales", "تحلیل باشگاه مشتریان", summary, "موتور قطعی باشگاه TeaShop", widgets, [
      { metricId: "club.repeat_rate", label: "نرخ تکرار خرید", definition: "سهم اعضایی که حداقل دو فاکتور یکتا دارند.", formula: "customers(invoice_count >= 2) ÷ distinct customers × 100", source: "management.db / club_lines", asOf: generatedAt },
      { metricId: "club.retention_rate", label: "نرخ نگهداشت", definition: "سهم اعضایی که حداکثر ۶۰ روز از آخرین خریدشان گذشته است.", formula: "customers(recency_days <= 60) ÷ distinct customers × 100", source: "management.db / club_lines", asOf: generatedAt },
    ], ["اعضا و تکرار خرید در جمعیت و دوره انتخاب‌شده محاسبه می‌شوند؛ این نرخ، cohort-retention نیست."]), appliedContext: scope.context },
  };
}

function basketAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  if (!/(سبد خرید|هم.?خرید|اقلام هر (فاکتور|سفارش)|چند.?محصول)/.test(text)) return null;
  const scope = calculationTimeScope(message, db, "sales_lines");
  const where = scope.clauses.length ? `WHERE ${scope.clauses.join(" AND ")}` : "";
  // Keep memory bounded for large sales workbooks: aggregate invoice baskets in
  // SQLite and return one summary row instead of materializing every invoice in JS.
  const aggregate = db.prepare(`
    WITH baskets AS (
      SELECT invoice_key, SUM(net_amount) AS sales, SUM(qty) AS items,
        COUNT(DISTINCT product_code) AS products, COUNT(DISTINCT product_group) AS groupsCount
      FROM sales_lines ${where} GROUP BY invoice_key
    )
    SELECT COUNT(*) AS invoices, COALESCE(SUM(sales),0) AS totalSales,
      COALESCE(SUM(items),0) AS totalItems,
      SUM(CASE WHEN products >= 2 THEN 1 ELSE 0 END) AS multiProductInvoices,
      SUM(CASE WHEN groupsCount >= 2 THEN 1 ELSE 0 END) AS crossGroupInvoices,
      SUM(CASE WHEN items <= 1 THEN 1 ELSE 0 END) AS bandOne,
      SUM(CASE WHEN items > 1 AND items <= 3 THEN 1 ELSE 0 END) AS bandTwoThree,
      SUM(CASE WHEN items > 3 AND items <= 5 THEN 1 ELSE 0 END) AS bandFourFive,
      SUM(CASE WHEN items > 5 THEN 1 ELSE 0 END) AS bandMoreFive
    FROM baskets
  `).get(scope.params) as {
    invoices: number; totalSales: number; totalItems: number;
    multiProductInvoices: number; crossGroupInvoices: number;
    bandOne: number; bandTwoThree: number; bandFourFive: number; bandMoreFive: number;
  };
  if (!aggregate.invoices) return null;
  const totalSales = Number(aggregate.totalSales || 0);
  const totalItems = Number(aggregate.totalItems || 0);
  const multiProductRate = Number(aggregate.multiProductInvoices || 0) / aggregate.invoices * 100;
  const crossGroupRate = Number(aggregate.crossGroupInvoices || 0) / aggregate.invoices * 100;
  const bands = [
    { label: "۱ قلم", value: Number(aggregate.bandOne || 0) },
    { label: "۲ تا ۳ قلم", value: Number(aggregate.bandTwoThree || 0) },
    { label: "۴ تا ۵ قلم", value: Number(aggregate.bandFourFive || 0) },
    { label: "بیش از ۵ قلم", value: Number(aggregate.bandMoreFive || 0) },
  ];
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "basket.aov", title: "میانگین ارزش سبد", value: totalSales / aggregate.invoices, unit: "rial" },
    { type: "kpi", metricId: "basket.items_per_invoice", title: "میانگین اقلام هر فاکتور", value: totalItems / aggregate.invoices, unit: "count" },
    { type: "kpi", metricId: "basket.multi_product_rate", title: "نرخ سبد چندمحصولی", value: multiProductRate, unit: "percent" },
    { type: "kpi", metricId: "basket.cross_group_rate", title: "نرخ خرید بین‌گروهی", value: crossGroupRate, unit: "percent" },
    { type: "chart", chartType: "donut", title: "توزیع اندازه سبد", labels: bands.map((row) => row.label), series: [{ metricId: "basket.size", name: "فاکتور", values: bands.map((row) => row.value), unit: "count" }] },
  ];
  const summary = `میانگین ${Number(totalItems / aggregate.invoices).toLocaleString("fa-IR", { maximumFractionDigits: 0 })} قلم در هر فاکتور؛ نرخ سبد چندمحصولی ${multiProductRate.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪.`;
  const generatedAt = new Date().toISOString();
  return { reply: summary, measures: ["basket.aov", "basket.items_per_invoice", "basket.multi_product_rate", "basket.cross_group_rate"], dimension: null,
    presentation: { ...presentation("sales", "تحلیل سبد خرید", summary, "موتور قطعی سبد خرید TeaShop", widgets, [{ metricId: "basket.multi_product_rate", label: "نرخ سبد چندمحصولی", definition: "سهم فاکتورهای دارای حداقل دو محصول یکتا.", formula: "invoices(distinct_products >= 2) ÷ distinct invoices × 100", source: "management.db / sales_lines", asOf: generatedAt }]), appliedContext: scope.context } };
}

function scopedSalesAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  const center = /ایکامرس|ای ?کامرس|e-?commerce/.test(text) ? "e-commerce" : /هورکا/.test(text) ? "هورکا" : null;
  // Section jobs and report tools also use report titles (e.g. "گزارش ایکامرس").
  // A title is a valid channel overview request even without repeating "فروش".
  const channelReportTitle = /^گزارش(?: کلی)? (?:ایکامرس|ای ?کامرس|e-?commerce|هورکا)$/.test(text);
  if (!center || (!channelReportTitle && !/(فروش|روند|درآمد|فاکتور|تعداد|افت|کاهش|رشد|نسبت به|مقایسه)/.test(text)) || /تارگت|مشتریان هورکا|وضعیت.*هورکا/.test(text)) return null;
  // A channel overview cannot stand in for an employee/product ranking.
  if (/(?:هر|تفکیک|برترین|برتر).*?(?:ویزیتور|بازاریاب|محصول|کالا|مشتری)|(?:ویزیتور|بازاریاب|محصول|کالا|مشتری).*?(?:برتر|رتبه)/.test(text)) return null;
  const comparePrevious = /(?:مقایسه|نسبت به).*(?:ماه قبل|ماه پیش|ماه گذشته)|(?:ماه قبل|ماه پیش|ماه گذشته).*مقایسه/.test(text);
  const scope = calculationTimeScope(comparePrevious ? message.replace(/ماه قبل|ماه پیش|ماه گذشته/g, "آخرین ماه") : message, db, "sales_lines");
  const clauses = ["center = @center", ...scope.clauses];
  const params: Record<string, string | number> = { center, ...scope.params };
  const quantityMode = /فروش تعدادی|مقدار فروش|تعداد واحد/.test(text);
  const where = `WHERE ${clauses.join(" AND ")}`;
  const totals = db.prepare(`SELECT COALESCE(SUM(net_amount),0) AS sales, COALESCE(SUM(qty),0) AS quantity, COUNT(DISTINCT invoice_key) AS invoices, COUNT(DISTINCT customer_code) AS customers FROM sales_lines ${where}`).get(params) as { sales: number; quantity: number; invoices: number; customers: number };
  let trendWhere = where; let trendParams = params;
  if (comparePrevious && scope.params.year && scope.params.scopeMonth0 && !scope.params.scopeMonth1) {
    const currentMonth = scope.params.scopeMonth0;
    trendWhere = "WHERE center=@center AND ((year_jalali=@cy AND month_num=@cm) OR (year_jalali=@py AND month_num=@pm))";
    trendParams = { center, cy: scope.params.year, cm: currentMonth, py: currentMonth === 1 ? scope.params.year - 1 : scope.params.year, pm: currentMonth === 1 ? 12 : currentMonth - 1 };
  }
  const trend = db.prepare(`SELECT CAST(year_jalali AS TEXT)||'/'||printf('%02d',month_num) AS label, SUM(net_amount) AS sales, SUM(qty) AS quantity FROM sales_lines ${trendWhere} GROUP BY year_jalali,month_num ORDER BY year_jalali,month_num`).all(trendParams) as Array<{ label: string; sales: number; quantity: number }>;
  const latest = trend.at(-1);
  const previous = trend.at(-2);
  const latestValue = quantityMode ? latest?.quantity : latest?.sales;
  const previousValue = quantityMode ? previous?.quantity : previous?.sales;
  const periodChangePct = latestValue !== undefined && previousValue !== undefined && previousValue !== 0
    ? ((latestValue - previousValue) / Math.abs(previousValue)) * 100
    : null;
  let drivers: Array<{ productName: string; currentSales: number; previousSales: number; delta: number; contributionPct: number }> = [];
  if (latest && previous && !quantityMode) {
    const [latestYear, latestMonth] = latest.label.split("/").map(Number);
    const [previousYear, previousMonth] = previous.label.split("/").map(Number);
    const driverRows = db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(product_name),''),'بدون نام محصول') AS productName,
        SUM(CASE WHEN year_jalali=@latestYear AND month_num=@latestMonth THEN net_amount ELSE 0 END) AS currentSales,
        SUM(CASE WHEN year_jalali=@previousYear AND month_num=@previousMonth THEN net_amount ELSE 0 END) AS previousSales
      FROM sales_lines
      WHERE center=@center
        AND ((year_jalali=@latestYear AND month_num=@latestMonth)
          OR (year_jalali=@previousYear AND month_num=@previousMonth))
      GROUP BY COALESCE(NULLIF(TRIM(product_name),''),'بدون نام محصول')
    `).all({ center, latestYear, latestMonth, previousYear, previousMonth }) as Array<{ productName: string; currentSales: number; previousSales: number }>;
    const totalDelta = latest.sales - previous.sales;
    drivers = driverRows.map((row) => {
      const delta = Number(row.currentSales || 0) - Number(row.previousSales || 0);
      return {
        productName: row.productName,
        currentSales: Number(row.currentSales || 0),
        previousSales: Number(row.previousSales || 0),
        delta,
        contributionPct: totalDelta !== 0 ? delta / Math.abs(totalDelta) * 100 : 0,
      };
    }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 12);
  }
  const leadingDriver = drivers[0];
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "sales.net_amount", title: `فروش ریالی ${center}`, value: totals.sales, unit: "rial" },
    { type: "kpi", metricId: "sales.quantity", title: `فروش تعدادی ${center}`, value: totals.quantity, unit: "count" },
    { type: "kpi", metricId: "sales.invoice_count", title: "تعداد فاکتور", value: totals.invoices, unit: "count" },
    { type: "kpi", metricId: "sales.aov", title: "میانگین ارزش فاکتور", value: totals.invoices ? totals.sales / totals.invoices : 0, unit: "rial" },
    ...(periodChangePct === null ? [] : [{ type: "kpi" as const, metricId: "sales.period_change_pct", title: "تغییر فروش آخرین دوره", value: periodChangePct, unit: "percent" as const, trendPct: periodChangePct, trendLabel: `${latest?.label} نسبت به ${previous?.label}` }]),
    { type: "chart", chartType: "line", title: `روند فروش ${center}`, labels: trend.map((row) => row.label), series: [{ metricId: "sales.net_amount", name: "فروش ریالی", values: trend.map((row) => row.sales), unit: "rial" }] },
    ...(drivers.length ? [{
      type: "chart" as const, chartType: "bar" as const, title: "اثر محصولات بر تغییر فروش آخرین دوره",
      labels: drivers.map((row) => row.productName),
      series: [{ metricId: "sales.product_delta", name: "تغییر فروش", values: drivers.map((row) => row.delta), unit: "rial" as const }],
    }, {
      type: "table" as const, title: "محرک‌های محصولی تغییر فروش",
      columns: [
        { key: "productName", label: "محصول", unit: "text" as const },
        { key: "currentSales", label: "فروش دوره جاری", unit: "rial" as const },
        { key: "previousSales", label: "فروش دوره قبل", unit: "rial" as const },
        { key: "delta", label: "تغییر", unit: "rial" as const },
        { key: "contributionPct", label: "سهم از تغییر", unit: "percent" as const },
      ],
      rows: drivers,
    }] : []),
  ];
  const changeSummary = periodChangePct === null
    ? "برای مقایسه دوره‌ای، حداقل دو دوره فروش لازم است."
    : `فروش آخرین دوره نسبت به دوره قبل ${Math.abs(periodChangePct).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ ${periodChangePct >= 0 ? "رشد" : "کاهش"} کرده است`;
  const driverSummary = leadingDriver
    ? `؛ بزرگ‌ترین محرک محصولی «${leadingDriver.productName}» با تغییر ${leadingDriver.delta.toLocaleString("fa-IR")} ریال است`
    : "";
  const summary = `${quantityMode ? "فروش تعدادی" : "فروش ریالی"} ${center} برابر ${(quantityMode ? totals.quantity : totals.sales).toLocaleString("fa-IR", { maximumFractionDigits: 0 })} ${quantityMode ? "واحد" : "ریال"} در ${totals.invoices.toLocaleString("fa-IR")} فاکتور است. ${changeSummary}${driverSummary}.`;
  const generatedAt = new Date().toISOString();
  const channelPresentation = presentation("sales", `تحلیل ${center}`, summary, "موتور قطعی فروش کانالی TeaShop", widgets, [
      { metricId: "sales.net_amount", label: `فروش ${center}`, definition: "فروش محدودشده به مرکز فروش درخواست‌شده.", formula: "SUM(net_amount) WHERE center = requested_center", source: "management.db / sales_lines", asOf: generatedAt },
      { metricId: "sales.product_delta", label: "محرک محصولی تغییر فروش", definition: "تغییر فروش هر محصول بین دو دوره آخر در همان مرکز فروش؛ مرتب‌شده بر اساس قدر مطلق اثر.", formula: "product_sales(latest_period) - product_sales(previous_period)", source: "management.db / sales_lines", asOf: generatedAt },
    ], periodChangePct === null ? ["برای تحلیل تغییر، داده حداقل دو دوره لازم است."] : ["مقایسه بین دو دوره آخر دارای رکورد انجام می‌شود؛ نبود رکورد به‌معنای فروش صفر نیست.", "ماه آخر ممکن است هنوز کامل نباشد؛ مقایسه ماه ناقص با ماه کامل، افت عملکرد هم‌دوره را ثابت نمی‌کند.", "اثر محصول هم‌بستگی عددی با تغییر فروش است و به‌تنهایی رابطه علّی را اثبات نمی‌کند."]);
  if (quantityMode) {
    const chart = widgets.find(w => w.type === "chart" && w.chartType === "line");
    if (chart?.type === "chart") chart.series = [{ metricId: "sales.quantity", name: "فروش تعدادی", values: trend.map(row => row.quantity), unit: "count" }];
  }
  channelPresentation.appliedContext = { period: scope.context.period === "کل تاریخچه" && trend.length ? `${trend[0].label} تا ${trend.at(-1)!.label}` : scope.context.period, filters: [`مرکز فروش: ${center}`] };
  channelPresentation.queryContext = { operation: "filter", metric: "rial", filters: [{ dimension: "center", label: "مرکز فروش", value: center, mode: "include" }], sourceDataMutated: false };
  return { reply: summary, measures: ["sales.net_amount", "sales.quantity", "sales.invoice_count", "sales.aov", "sales.period_change_pct", "sales.product_delta"], dimension: "period", presentation: channelPresentation };
}

function horecaCustomerAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  if (!/(مشتریان هورکا|وضعیت.*هورکا|فعال.*هورکا|غیرفعال.*هورکا|پایان کار.*هورکا)/.test(text)) return null;
  const latest = (db.prepare("SELECT MAX(invoice_date_jalali) AS value FROM sales_lines WHERE center='هورکا'").get() as { value: string | null }).value;
  if (!latest) return null;
  const latestJdn = jalaliStrToJdn(latest) ?? 0;
  const rows = db.prepare(`SELECT customer_code AS customerCode, MAX(customer_name) AS customerName, MAX(invoice_date_jalali) AS lastPurchase, COUNT(DISTINCT invoice_key) AS invoices, SUM(net_amount) AS sales FROM sales_lines WHERE center='هورکا' GROUP BY customer_code`).all() as Array<{ customerCode: string; customerName: string; lastPurchase: string; invoices: number; sales: number }>;
  const customers = rows.map((row) => {
    const days = Math.max(0, latestJdn - (jalaliStrToJdn(row.lastPurchase) ?? latestJdn));
    return { ...row, daysSinceLastPurchase: days, status: classifyHorecaStatus(row.customerName, days) };
  });
  const statuses = ["فعال", "غیرفعال", "پایان کار"].map((status) => ({ status, value: customers.filter((row) => row.status === status).length }));
  const actionRows = customers.filter((row) => row.status !== "فعال").sort((a, b) => b.sales - a.sales).slice(0, 30);
  const widgets: AnalyticsWidget[] = [
    ...statuses.map((row) => ({ type: "kpi" as const, metricId: `horeca.${row.status}`, title: `مشتری ${row.status}`, value: row.value, unit: "count" as const })),
    { type: "chart", chartType: "donut", title: "وضعیت مشتریان هورکا", labels: statuses.map((row) => row.status), series: [{ metricId: "horeca.status", name: "مشتری", values: statuses.map((row) => row.value), unit: "count" }] },
    { type: "table", title: "فهرست اقدام مشتریان هورکا", columns: [{ key: "customerName", label: "مشتری", unit: "text" }, { key: "status", label: "وضعیت", unit: "text" }, { key: "daysSinceLastPurchase", label: "روز از آخرین خرید", unit: "count" }, { key: "sales", label: "فروش تاریخی", unit: "rial" }], rows: actionRows } satisfies TableWidget,
  ];
  const summary = statuses.map((row) => `${row.status}: ${row.value.toLocaleString("fa-IR")}`).join("؛ ");
  const generatedAt = new Date().toISOString();
  return { reply: summary, measures: ["horeca.active", "horeca.inactive", "horeca.ended"], dimension: "customer",
    presentation: presentation("sales", "وضعیت مشتریان هورکا", summary, "موتور قطعی مشتریان هورکا", widgets, [{ metricId: "horeca.status", label: "وضعیت مشتری هورکا", definition: "فهرست پایان‌کار مقدم است؛ سایر مشتریان با بیش از ۶۰ روز عدم خرید غیرفعال‌اند.", formula: "end_list ? ended : days_since_last_purchase > 60 ? inactive : active", source: "management.db / sales_lines", asOf: generatedAt }]) };
}

function pnlSummaryAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const text = normalize(message);
  if (!/(هزینه|حقوق|بهای تمام شده|بهای تمام.?شده)/.test(text)) return null;
  const latest = (db.prepare("SELECT MAX(month_seq) AS value FROM pnl_summary").get() as { value: number | null }).value;
  if (latest === null) return null;
  const rows = db.prepare("SELECT item, item_key AS itemKey, category, amount_rial AS amount FROM pnl_summary WHERE month_seq=@latest ORDER BY ABS(amount_rial) DESC").all({ latest }) as Array<{ item: string; itemKey: string; category: string; amount: number }>;
  const costs = rows.filter((row) => row.category === "هزینه");
  const payroll = Math.abs(rows.filter((row) => row.item.includes("حقوق") || row.item.includes("پاداش")).reduce((sum, row) => sum + row.amount, 0));
  const cogs = Math.abs(rows.filter((row) => row.itemKey === "cogs").reduce((sum, row) => sum + row.amount, 0));
  const totalExpenses = Math.abs(costs.reduce((sum, row) => sum + row.amount, 0));
  const widgets: AnalyticsWidget[] = [
    { type: "kpi", metricId: "pnl.total_expenses", title: "کل هزینه‌ها", value: totalExpenses, unit: "rial" },
    { type: "kpi", metricId: "pnl.payroll", title: "حقوق و پاداش", value: payroll, unit: "rial" },
    { type: "kpi", metricId: "pnl.cogs", title: "بهای تمام‌شده", value: cogs, unit: "rial" },
    { type: "chart", chartType: "bar", title: "تفکیک هزینه‌های آخرین دوره", labels: costs.slice(0, 15).map((row) => row.item), series: [{ metricId: "pnl.expense_breakdown", name: "هزینه", values: costs.slice(0, 15).map((row) => Math.abs(row.amount)), unit: "rial" }] },
  ];
  const summary = `هزینه‌های آخرین دوره ${totalExpenses.toLocaleString("fa-IR")} ریال، حقوق و پاداش ${payroll.toLocaleString("fa-IR")} ریال و بهای تمام‌شده ${cogs.toLocaleString("fa-IR")} ریال است.`;
  const generatedAt = new Date().toISOString();
  return { reply: summary, measures: ["pnl.total_expenses", "pnl.payroll", "pnl.cogs"], dimension: null,
    presentation: presentation("pnl", "تحلیل هزینه و حقوق", summary, "موتور قطعی سود و زیان TeaShop", widgets, [{ metricId: "pnl.total_expenses", label: "کل هزینه‌ها", definition: "قدر مطلق جمع اقلام طبقه‌بندی‌شده به‌عنوان هزینه در آخرین دوره.", formula: "ABS(SUM(amount_rial)) WHERE category='هزینه' AND latest(month_seq)", source: "management.db / pnl_summary", asOf: generatedAt }]) };
}

export function tryBuildDomainSemanticAnalysis(message: string, db: Database.Database): DomainSemanticResult | null {
  const result = targetAnalysis(message, db)
    ?? clubAnalysis(message, db)
    ?? basketAnalysis(message, db)
    ?? horecaCustomerAnalysis(message, db)
    ?? scopedSalesAnalysis(message, db)
    ?? pnlSummaryAnalysis(message, db);
  if (result) result.presentation.executionRecipe ??= { kind: "semantic", question: message };
  return result;
}
