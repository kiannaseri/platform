import { brand, paletteByMode, semantic } from "../../app/theme/palette";
import { useThemeModeStore } from "../../app/store/themeModeStore";

export const chartPalette = [brand.primaryLight, brand.primary, semantic.positive, semantic.info, semantic.warning, semantic.danger, semantic.neutral];

// رنگ‌های ECharts روی canvas رسم می‌شوند، پس برخلاف surface.xxx در palette.ts
// نمی‌توانند از متغیر CSS استفاده کنند (fillStyle مقدار var() را نمی‌فهمد) — هر
// نموداری که از این فایل استفاده می‌کند باید useEchartsTheme() را صدا بزند تا با
// تغییر حالت روشن/تیره دوباره رندر شود.
const THEMES = {
  dark: {
    baseTextStyle: { color: "rgba(241,247,246,0.88)", fontFamily: "Yekan Bakh FaNum, Tahoma, sans-serif", fontSize: 12 },
    axisCommon: {
      axisLine: { lineStyle: { color: "rgba(255,255,255,0.15)" } },
      axisLabel: { color: "rgba(211,226,223,0.72)", fontFamily: "Yekan Bakh FaNum", fontSize: 11.5 },
      splitLine: { lineStyle: { color: "rgba(75,201,192,0.075)" } },
    },
    tooltipCommon: {
      backgroundColor: "rgba(4,12,12,0.96)",
      borderColor: "rgba(75,201,192,0.24)",
      textStyle: { color: "#F1F7F6", fontFamily: "Yekan Bakh FaNum", fontSize: 13 },
      // confine:true تولتیپ را همیشه داخل مرزهای کانتینر نمودار نگه می‌دارد — بدون
      // این، نزدیک لبه‌ی راست/پایین یک کارت (که خودش overflow:hidden دارد) تولتیپ
      // می‌توانست بخشی بریده/پنهان بشود یا بیرون از کارت بیفتد.
      confine: true,
    },
    splitArea: ["rgba(75,201,192,0.018)", "rgba(75,201,192,0.04)"],
    pointBorder: "rgba(75,201,192,0.38)",
    pointBorderEmphasis: "rgba(98,216,208,0.82)",
    pageBg: paletteByMode.dark.background,
    neutralFill: "rgba(145,160,158,0.22)",
  },
  light: {
    baseTextStyle: { color: "rgba(7,18,18,0.86)", fontFamily: "Yekan Bakh FaNum, Tahoma, sans-serif", fontSize: 12 },
    axisCommon: {
      axisLine: { lineStyle: { color: "rgba(20,20,30,0.18)" } },
      axisLabel: { color: "rgba(7,18,18,0.72)", fontFamily: "Yekan Bakh FaNum", fontSize: 11.5 },
      splitLine: { lineStyle: { color: "rgba(20,20,30,0.08)" } },
    },
    tooltipCommon: {
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "rgba(20,20,30,0.14)",
      textStyle: { color: "#1A1B1E", fontFamily: "Yekan Bakh FaNum", fontSize: 13 },
      confine: true,
    },
    splitArea: ["rgba(20,20,30,0.02)", "rgba(20,20,30,0.045)"],
    pointBorder: "rgba(20,20,30,0.3)",
    pointBorderEmphasis: "rgba(20,20,30,0.6)",
    pageBg: paletteByMode.light.background,
    neutralFill: "rgba(20,20,30,0.14)",
  },
} as const;

export function useEchartsTheme() {
  const mode = useThemeModeStore((s) => s.mode);
  return THEMES[mode];
}
