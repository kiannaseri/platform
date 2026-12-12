export const brand = {
  // مقادیر هویتی مستقیم از برندبوک TShop: Pantone 3292 C / RGB 0,96,96.
  primary: "#006060",
  primaryDark: "#003E3E",
  // نسخه روشن‌تر فقط برای کنتراست تعامل روی زمینه مشکی است، نه رنگ هویتی جایگزین.
  primaryLight: "#4BC9C0",
  secondary: "#62D8D0",
  secondaryDark: "#2FA79F",
};

export const brandGrey = "#A7B4B2";

// رنگ‌های عملیاتی برای معنا، نه تزئین. این تمایز اجازه می‌دهد کاربر با یک نگاه
// بهبود، هشدار، ریسک و اطلاعات خنثی را تشخیص دهد.
export const semantic = {
  positive: "#48B978",
  warning: "#D4A24C",
  danger: "#E0645A",
  info: "#5A9BD5",
  neutral: "#91A09E",
};

// این مقادیر رنگ واقعی نیستند؛ به متغیرهای CSS اشاره می‌کنند که createAppTheme
// (در theme.ts) بسته به حالت روشن/تیره در سطح :root تعریف می‌کند. یعنی همه‌ی
// کامپوننت‌هایی که از قبل surface.xxx استفاده می‌کردند (سایدبار، فیلتر سراسری،
// جدول‌ها و ...) بدون هیچ تغییری بین دو حالت سوییچ می‌شوند.
export const surface = {
  background: "var(--ssap-bg)",
  glass: "var(--ssap-glass)",
  glassStrong: "var(--ssap-glass-strong)",
  glassHover: "var(--ssap-glass-hover)",
  border: "var(--ssap-border)",
  borderStrong: "var(--ssap-border-strong)",
  // پس‌زمینه‌ی کاملاً کدر برای هدر جدول‌های اسکرول‌شونده (نباید با محتوای زیرش قاطی شود)
  tableHeaderBg: "var(--ssap-table-header-bg)",
};

export const glassBlur = "blur(16px) saturate(125%)";

export interface PaletteModeValues {
  background: string;
  glass: string;
  glassStrong: string;
  glassHover: string;
  border: string;
  borderStrong: string;
  tableHeaderBg: string;
  textPrimary: string;
  textSecondary: string;
  chipBg: string;
  bodyGradient: string;
  paperShadow: string;
}

// مقادیر واقعیِ هر حالت — theme.ts این‌ها را هم مستقیماً در پالت MUI (متن/پس‌زمینه)
// و هم به‌صورت متغیر CSS در :root تزریق می‌کند.
export const paletteByMode: Record<"dark" | "light", PaletteModeValues> = {
  dark: {
    background: "#000000",
    glass: "rgba(7, 14, 14, 0.86)",
    glassStrong: "rgba(4, 12, 12, 0.96)",
    glassHover: "rgba(75, 201, 192, 0.075)",
    border: "rgba(75, 201, 192, 0.14)",
    borderStrong: "rgba(75, 201, 192, 0.30)",
    tableHeaderBg: "#071212",
    textPrimary: "#F1F7F6",
    textSecondary: "rgba(211,226,223,0.68)",
    chipBg: "rgba(75,201,192,0.08)",
    bodyGradient: [
      "radial-gradient(ellipse 70% 48% at 82% -8%, rgba(0,96,96,0.38), transparent 68%)",
      "radial-gradient(ellipse 42% 30% at 4% 108%, rgba(0,96,96,0.13), transparent 72%)",
    ].join(", "),
    paperShadow: "0 16px 42px rgba(0,0,0,0.34)",
  },
  light: {
    background: "#F2F7F6",
    glass: "rgba(255, 255, 255, 0.86)",
    glassStrong: "rgba(255, 255, 255, 0.96)",
    glassHover: "rgba(0, 96, 96, 0.055)",
    border: "rgba(0, 96, 96, 0.12)",
    borderStrong: "rgba(0, 96, 96, 0.25)",
    tableHeaderBg: "#E5F0EE",
    textPrimary: "#071212",
    textSecondary: "rgba(7,18,18,0.64)",
    chipBg: "rgba(0,96,96,0.065)",
    bodyGradient: [
      "radial-gradient(ellipse 68% 46% at 84% -8%, rgba(0,96,96,0.14), transparent 68%)",
      "radial-gradient(ellipse 38% 28% at 3% 106%, rgba(0,96,96,0.07), transparent 72%)",
    ].join(", "),
    paperShadow: "0 12px 32px rgba(0,48,48,0.08)",
  },
};
