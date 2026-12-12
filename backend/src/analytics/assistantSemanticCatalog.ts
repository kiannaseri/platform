import type { AppRole } from "../security/authorization";
import { canReadPnl } from "../security/analyticsAccess";
import { analyticsPagesForRole } from "./analyticsKnowledgeCatalog";
import { SEMANTIC_MEASURE_CATALOG } from "./semanticMeasureAgent";

export type SemanticCatalogKind = "metric" | "dimension" | "dataset" | "report";

export interface SemanticCatalogEntry {
  id: string;
  kind: SemanticCatalogKind;
  label: string;
  aliases: string[];
  description: string;
  source: string;
  unit?: "rial" | "count" | "percent";
  sensitive?: "pnl";
  path?: string;
}

const entries: SemanticCatalogEntry[] = [
  { id: "sales.net_amount", kind: "metric", label: "فروش ریالی", aliases: ["خالص فروش", "مبلغ فروش", "درآمد فروش"], description: "جمع ستون خالص فروش در گزارش فروش کل یکپارچه", source: "sales_lines.net_amount", unit: "rial" },
  { id: "sales.quantity", kind: "metric", label: "فروش تعدادی", aliases: ["مقدار فروش", "تعداد فروش"], description: "جمع ستون مقدار در شیت گزارش فروش", source: "sales_lines.qty", unit: "count" },
  { id: "sales.invoice_count", kind: "metric", label: "تعداد فاکتور", aliases: ["تعداد سفارش"], description: "تعداد یکتای فاکتور", source: "sales_lines.invoice_key", unit: "count" },
  { id: "sales.unique_customers", kind: "metric", label: "مشتری یکتا", aliases: ["تعداد مشتری"], description: "تعداد کد مشتری یکتا", source: "sales_lines.customer_code", unit: "count" },
  { id: "sales.aov", kind: "metric", label: "میانگین ارزش فاکتور", aliases: ["میانگین سبد", "ارزش سبد"], description: "فروش ریالی تقسیم بر تعداد فاکتور", source: "sales_lines", unit: "rial" },
  { id: "receivables.unpaid", kind: "metric", label: "مانده مطالبات", aliases: ["مطالبات", "بدهی مشتری"], description: "جمع مانده پرداخت‌نشده", source: "receivables.amount_unpaid", unit: "rial" },
  { id: "receivables.collection_rate", kind: "metric", label: "نرخ وصول", aliases: ["درصد وصول"], description: "مبلغ وصول‌شده تقسیم بر مبلغ خالص فاکتور", source: "receivables", unit: "percent" },
  { id: "targets.achievement", kind: "metric", label: "تحقق تارگت", aliases: ["درصد هدف", "عملکرد نسبت به هدف"], description: "عملکرد واقعی تقسیم بر تارگت", source: "targets + sales_lines", unit: "percent" },
  { id: "sales.scorecard.complete", kind: "metric", label: "امتیاز کامل فروش", aliases: ["امتیاز کارنامه", "امتیاز فروشنده"], description: "امتیاز از ۱۲۰ بر اساس تارگت تعدادی و مرجع ریالی سه ماه قبل. در هورکا معیار جذب مشتری هم محاسبه می‌شود. با ابزار get_operational_report خوانده شود.", source: "targets + sales_lines", path: "/sales-scorecards" },
  { id: "horeca.new_customers", kind: "metric", label: "مشتری جدید هورکا", aliases: ["جذب مشتری", "اولین خرید هورکا"], description: "شمردن کدهای یکتا با اولین خرید معتبر ثبت‌شده در تاریخچهٔ کانال هورکا. با ابزار get_operational_report خوانده شود.", source: "sales_lines + targets", unit: "count", path: "/customers-horeca" },
  { id: "profit.net_sales", kind: "metric", label: "فروش خالص سود و زیان", aliases: ["فروش خالص"], description: "فروش خالص مبنای صورت سود و زیان", source: "pnl_detail.net_sales", unit: "rial", sensitive: "pnl" },
  { id: "profit.net_profit", kind: "metric", label: "سود ویژه", aliases: ["سود خالص", "سود نهایی"], description: "سود ویژه؛ مبنای تحلیل سود به تفکیک", source: "pnl_detail.net_profit", unit: "rial", sensitive: "pnl" },
  { id: "profit.net_margin", kind: "metric", label: "حاشیه سود ویژه", aliases: ["حاشیه سود خالص", "درصد سود"], description: "سود ویژه تقسیم بر فروش خالص", source: "pnl_detail", unit: "percent", sensitive: "pnl" },
  { id: "dimension.employee", kind: "dimension", label: "کارمند فروش", aliases: ["ویزیتور", "بازاریاب", "صندوق‌دار", "صندوق دار"], description: "فرد منتسب به فروش با نقش طبقه‌بندی‌شده", source: "sales_lines.employee" },
  { id: "dimension.center", kind: "dimension", label: "مرکز فروش", aliases: ["فروشگاه", "شعبه", "کانال"], description: "نام استاندارد مرکز فروش", source: "sales_lines.center" },
  { id: "dimension.product", kind: "dimension", label: "محصول", aliases: ["کالا", "نام کالا"], description: "نام محصول", source: "sales_lines.product_name" },
  { id: "dimension.group", kind: "dimension", label: "گروه کالا", aliases: ["گروه محصول"], description: "گروه‌بندی محصول", source: "sales_lines.product_group" },
  { id: "dimension.customer", kind: "dimension", label: "مشتری", aliases: ["خریدار"], description: "نام یا کد مشتری", source: "sales_lines.customer_name" },
  { id: "dimension.period", kind: "dimension", label: "دوره", aliases: ["ماه", "سال", "ماه قبل", "سه ماه"], description: "سال و ماه شمسی موجود در داده", source: "year_jalali + month_num" },
  { id: "dataset.sales", kind: "dataset", label: "گزارش فروش کل یکپارچه", aliases: ["ماژول فروش", "فروش کل"], description: "منبع اصلی فروش تعدادی و ریالی", source: "sales_lines" },
  { id: "dataset.receivables", kind: "dataset", label: "گزارش مانده مطالبات", aliases: ["مطالبات"], description: "فاکتورها، وصول و مانده", source: "receivables" },
  { id: "dataset.pnl", kind: "dataset", label: "سود و زیان", aliases: ["پی اند ال", "pnl"], description: "صورت سود و زیان کلی و تفکیکی", source: "pnl_detail", sensitive: "pnl" },
  { id: "report.sales", kind: "report", label: "گزارش فروش", aliases: ["صفحه فروش"], description: "روند، رتبه‌بندی، درخت تحلیل و ترکیب فروش", source: "sales_lines", path: "/sales" },
  { id: "report.targets", kind: "report", label: "تارگت‌ها", aliases: ["اهداف"], description: "تارگت و تحقق صندوق‌دار، فروشگاه، ویزیتور و ایکامرس", source: "targets", path: "/targets" },
  { id: "report.receivables", kind: "report", label: "مانده مطالبات", aliases: ["وصول"], description: "تحلیل مطالبات و سن بدهی", source: "receivables", path: "/receivables" },
  { id: "report.pnl", kind: "report", label: "سود و زیان", aliases: ["حاشیه سود"], description: "سود و زیان کلی و تفکیکی", source: "pnl_detail", sensitive: "pnl", path: "/pnl" },
];

function normalize(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌\-_/.]+/g, " ")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

export function semanticCatalogForRole(role: AppRole): SemanticCatalogEntry[] {
  const safe = entries.filter((entry) => entry.sensitive !== "pnl" || canReadPnl(role));
  const pages: SemanticCatalogEntry[] = analyticsPagesForRole(role).filter(page => !safe.some(entry => entry.kind === "report" && entry.path === page.path)).map(page => ({
    id: `report.${page.path.replace(/\W/g, "_") || "overview"}`, kind: "report", label: page.title,
    aliases: [page.title, ...page.visuals], description: page.visuals.join("، "), source: page.datasets.join(" + "), path: page.path,
  }));
  const measures: SemanticCatalogEntry[] = SEMANTIC_MEASURE_CATALOG.filter(metric => canReadPnl(role) || !/^pnl|^profit/.test(metric.id)).filter(metric => !safe.some(entry => entry.id === metric.id)).map(metric => ({
    id: metric.id, kind: "metric", label: metric.label, aliases: metric.aliases, description: metric.description, source: metric.source, unit: metric.unit,
  }));
  return [...safe, ...pages, ...measures];
}

export function searchSemanticCatalog(query: string, role: AppRole, limit = 12): SemanticCatalogEntry[] {
  const needle = normalize(query);
  const tokens = needle.split(" ").filter((token) => token.length > 1);
  const scored = semanticCatalogForRole(role).map((entry) => {
    const haystack = normalize([entry.id, entry.label, ...entry.aliases, entry.description, entry.source, entry.path ?? ""].join(" "));
    const exactBusinessTerm = normalize(entry.label) === needle || entry.aliases.some((alias) => normalize(alias) === needle);
    const score = (exactBusinessTerm ? 25 : 0) + (haystack.includes(needle) ? 10 : 0)
      + tokens.reduce((sum, token) => sum + (haystack.includes(token) ? 1 : 0), 0);
    return { entry, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label, "fa"));
  return scored.slice(0, Math.max(1, Math.min(limit, 30))).map((item) => item.entry);
}
