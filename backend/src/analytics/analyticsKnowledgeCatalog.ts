export interface AnalyticsPageKnowledge {
  path: string;
  title: string;
  datasets: readonly string[];
  visuals: readonly string[];
}

export const ANALYTICS_PAGE_CATALOG: readonly AnalyticsPageKnowledge[] = Object.freeze([
  { path: "/", title: "گزارش مدیریتی", datasets: ["sales_lines", "receivables", "targets", "pnl_summary"], visuals: ["KPIهای مدیریتی", "روند ماهانه", "سهم مراکز", "رتبه کارکنان", "هشدارها"] },
  { path: "/sales", title: "فروش", datasets: ["sales_lines"], visuals: ["روند ریالی/تعدادی", "درخت تحلیل", "مرکز فروش", "کارمند", "گروه کالا", "محصول"] },
  { path: "/market-intelligence", title: "تحلیل رقبا", datasets: ["market_watch_checks", "market_watch_audience"], visuals: ["رصد منابع", "تعامل مخاطبان", "جایگاه برند", "تاریخچه مشاهده"] },
  { path: "/ecommerce", title: "ایکامرس", datasets: ["sales_lines"], visuals: ["فروش آنلاین", "سفارش", "مشتری", "محصول", "کارمند"] },
  { path: "/basket-analysis", title: "تحلیل سبد", datasets: ["sales_lines"], visuals: ["اندازه سبد", "سبد چندمحصولی", "هم‌خرید", "گروه و محصول"] },
  { path: "/sales/product-groups", title: "گروه‌های کالا", datasets: ["sales_lines"], visuals: ["سهم و رشد گروه", "مقایسه محصولات", "فروش ریالی و تعدادی"] },
  { path: "/targets", title: "تارگت", datasets: ["targets", "sales_lines"], visuals: ["تحقق هدف", "ویزیتور", "صندوق‌دار", "فروشگاه", "ایکامرس"] },
  { path: "/sales-scorecards", title: "کارنامه امتیاز فروش", datasets: ["targets", "sales_lines"], visuals: ["امتیاز کامل از ۱۲۰", "مرجع ریالی سه ماه قبل", "پوشش گروه‌ها", "امتیاز جذب هورکا"] },
  { path: "/customers-horeca", title: "مشتریان هورکا", datasets: ["sales_lines", "targets"], visuals: ["فعال", "غیرفعال", "پایان‌کار", "آخرین خرید", "مشتری جدید", "خریدار یکتا", "رشد جذب در روزهای متناظر"] },
  { path: "/customer-club", title: "باشگاه مشتریان", datasets: ["club_lines", "club_invoices"], visuals: ["LRFM", "وفاداری", "تکرار خرید", "نگهداشت", "اعتبار و امتیاز"] },
  { path: "/receivables", title: "مطالبات", datasets: ["receivables"], visuals: ["مانده", "وصول", "DSO", "سن بدهی", "مشتری و ویزیتور"] },
  { path: "/pnl", title: "سود و زیان", datasets: ["pnl_summary", "pnl_detail"], visuals: ["فروش خالص", "بهای تمام‌شده", "هزینه", "حقوق", "سود", "حاشیه"] },
  { path: "/alerts", title: "هشدارها", datasets: ["sales_lines", "receivables", "targets", "pnl_detail"], visuals: ["ناهنجاری", "ریسک", "اولویت اقدام"] },
  { path: "/forecast", title: "آینده‌نگری", datasets: ["sales_lines", "external_context"], visuals: ["پیش‌بینی", "سناریو", "محرک", "عدم قطعیت"] },
  { path: "/scenario-planner", title: "What-if", datasets: ["sales_lines", "pnl_summary"], visuals: ["سناریوی فروش", "هزینه", "حاشیه", "اثر تصمیم"] },
  { path: "/data-health", title: "سلامت داده", datasets: ["meta", "all"], visuals: ["تازگی", "کامل‌بودن", "اعتبار", "تکراری"] },
  { path: "/executive-output", title: "خروجی مدیریتی", datasets: ["sales_lines", "receivables", "pnl_summary"], visuals: ["خلاصه آماده جلسه", "خروجی Excel", "چاپ و PDF"] },
  { path: "/module-registry", title: "رجیستری ماژول‌ها", datasets: ["module_manifest"], visuals: ["فهرست قابلیت‌های فعال", "مسیر صفحات"] },
  { path: "/data-management", title: "مدیریت داده‌ها", datasets: ["meta", "source_schemas"], visuals: ["بارگذاری و کنترل قالب", "وضعیت بازسازی", "نسخه پشتیبان"] },
  { path: "/user-access", title: "مدیریت کاربران و هوش مصنوعی", datasets: [], visuals: ["سیاست دسترسی", "بودجه توکن", "سیاست یادگیری"] },
  { path: "/agent-lab", title: "تست ایجنت و چت بات", datasets: ["conversation_store"], visuals: ["آزمون مکالمه مجزا", "انتخاب مدل یا ایجنت", "منبع محاسبه"] },
  { path: "/agent-operations", title: "مدیریت ایجنت‌ها", datasets: ["agent_runtime_state", "specialized_agent_jobs"], visuals: ["وضعیت ایجنت", "اجرای فوری", "تاریخچه و یادگیری"] },
]);

export function analyticsPagesForRole(role: AppRole): AnalyticsPageKnowledge[] {
  return ANALYTICS_PAGE_CATALOG.filter(page => canReadPnl(role) || !["/pnl", "/scenario-planner", "/executive-output", "/user-access"].includes(page.path))
    .map(page => canReadPnl(role) ? page : { ...page, datasets: page.datasets.filter(source => !source.startsWith("pnl")) });
}
export function pageKnowledgeContext(currentPath?: string, role: AppRole = "owner"): string {
  const pages = analyticsPagesForRole(role);
  const active = pages.find((page) => page.path === currentPath);
  const catalog = pages.map((page) => `${page.path}: داده[${page.datasets.join(",")}] نمودار[${page.visuals.join("،")}]`).join("\n");
  return `# کاتالوگ صفحات، داده‌ها و نمودارها\n${active ? `صفحه فعلی کاربر: ${active.path} (${active.title})\n` : ""}${catalog}`;
}
import type { AppRole } from "../security/authorization";
import { canReadPnl } from "../security/analyticsAccess";
