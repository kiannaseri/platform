export type ModuleStatus = "active";

export interface ModuleManifestItem {
  id: string;
  label: string;
  path?: string;
  section?: string;
  requiredPermission?: string;
  status: ModuleStatus;
  description: string;
}

export const moduleManifest: readonly ModuleManifestItem[] = Object.freeze([
  { id: "dashboard", label: "گزارش مدیریتی", path: "/", status: "active", description: "نبض فروش، مطالبات و شبکه فروش تیشاپ" },
  { id: "sales", label: "فروش", path: "/sales", section: "فروش و بازاریابی", status: "active", description: "تحلیل تعدادی و ریالی فروش، محصول، مرکز و کارکنان" },
  { id: "competitive-intelligence", label: "تحلیل رقبا", path: "/market-intelligence", status: "active", description: "بازخورد، جایگاه برند و رصد چای و دمنوش در ایران" },
  { id: "ecommerce", label: "ایکامرس", path: "/ecommerce", status: "active", description: "فروش آنلاین، سفارش‌ها و رفتار خرید دیجیتال" },
  { id: "basket-analysis", label: "تحلیل سبد خرید", path: "/basket-analysis", status: "active", description: "اندازه سبد، هم‌خریدی محصولات و فرصت‌های فروش مکمل" },
  { id: "targets", label: "تارگت‌ها", path: "/targets", status: "active", description: "تحقق تارگت ویزیتور، صندوق‌دار، فروشگاه و ایکامرس" },
  { id: "sales-scorecards", label: "کارنامه امتیاز فروش", path: "/sales-scorecards", status: "active", description: "امتیاز تعدادی، ریالی و جذب مشتری در برابر تارگت و سابقه فروش" },
  { id: "horeca-customers", label: "وضعیت مشتریان هورکا", path: "/customers-horeca", section: "مشتریان و وفاداری", status: "active", description: "فعال، غیرفعال و پایان‌کار مشتریان کانال هورکا" },
  { id: "customer-club", label: "باشگاه مشتریان", path: "/customer-club", status: "active", description: "وفاداری، امتیاز، رده‌بندی و تحلیل LRFM" },
  { id: "stock", label: "موجودی و انبارها", path: "/stock", section: "انبار و موجودی", status: "active", description: "روزهای پوشش، نقشه انبارها، رسوب، جابه‌جایی و ABC" },
  { id: "receivables", label: "مانده مطالبات", path: "/receivables", section: "مالی", status: "active", description: "مانده، سن بدهی و نرخ وصول" },
  { id: "pnl", label: "سود و زیان", path: "/pnl", requiredPermission: "pnl:read", status: "active", description: "صورت سود و زیان و حاشیه‌ها" },
  { id: "alerts", label: "هشدارها", path: "/alerts", section: "تحلیل و آینده‌نگری", status: "active", description: "هشدارهای اولویت‌دار و اقدام‌پذیر" },
  { id: "forecast", label: "چشم‌انداز آینده", path: "/forecast", status: "active", description: "پیش‌بینی و روندهای آتی" },
  { id: "scenario", label: "تحلیل What-if", path: "/scenario-planner", requiredPermission: "pnl:read", status: "active", description: "شبیه‌سازی سناریو بدون تغییر داده اصلی" },
  { id: "executive-output", label: "خروجی مدیریتی", path: "/executive-output", requiredPermission: "pnl:read", status: "active", description: "نسخه آماده جلسه در قالب Excel و چاپ/PDF" },
  { id: "data-health", label: "مرکز سلامت داده", path: "/data-health", section: "اعتماد و حاکمیت", requiredPermission: "data:read", status: "active", description: "تازگی، کامل‌بودن، اعتبار و یکتایی منابع" },
  { id: "module-registry", label: "رجیستری ماژول‌ها", path: "/module-registry", status: "active", description: "نمای شفاف قابلیت‌های فعال این استقرار" },
  { id: "data-management", label: "مدیریت داده‌ها", path: "/data-management", section: "مدیریت سیستم", requiredPermission: "data:write", status: "active", description: "ورود، اعتبارسنجی، انتشار و بازگردانی داده" },
  { id: "agent-lab", label: "تست ایجنت و چت بات", path: "/agent-lab", requiredPermission: "assistant:use", status: "active", description: "محیط مستقل آزمون مکالمه، مسیریابی ایجنت‌ها و پاسخ زمینه‌مند" },
  { id: "agent-operations", label: "مدیریت ایجنت‌ها", path: "/agent-operations", section: "مدیریت سیستم", requiredPermission: "agents:manage", status: "active", description: "پایش، فعال‌سازی، اجرای فوری و یادگیری آفلاین ایجنت‌های تخصصی" },
  { id: "user-access", label: "مدیریت کاربران و هوش مصنوعی", path: "/user-access", section: "مدیریت سیستم", requiredPermission: "users:manage", status: "active", description: "حساب‌های کاربری، دسترسی گزارش‌ها و ایجنت‌ها و سقف مصرف مدل" },
]);

const enabledIds = new Set(
  (import.meta.env.VITE_ENABLED_MODULES as string | undefined)?.split(",").map((id) => id.trim()).filter(Boolean) ?? [],
);

export function isModuleEnabled(item: ModuleManifestItem): boolean {
  return item.status === "active" && (item.id === "user-access" || enabledIds.size === 0 || enabledIds.has(item.id));
}
