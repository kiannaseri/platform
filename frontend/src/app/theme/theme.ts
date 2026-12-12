import { createTheme } from "@mui/material/styles";
import { brand, surface, glassBlur, paletteByMode, type PaletteModeValues } from "./palette";

function buildCssVars(v: PaletteModeValues) {
  return {
    "--ssap-bg": v.background,
    "--ssap-glass": v.glass,
    "--ssap-glass-strong": v.glassStrong,
    "--ssap-glass-hover": v.glassHover,
    "--ssap-border": v.border,
    "--ssap-border-strong": v.borderStrong,
    "--ssap-table-header-bg": v.tableHeaderBg,
  };
}

export function createAppTheme(mode: "dark" | "light") {
  const v = paletteByMode[mode];

  return createTheme({
    direction: "rtl",
    typography: {
      fontFamily: '"Yekan Bakh FaNum", Tahoma, Arial, sans-serif',
      fontSize: 15,
      h1: { fontWeight: 800, fontSize: "2.25rem", lineHeight: 1.25 },
      h2: { fontWeight: 800, fontSize: "1.875rem", lineHeight: 1.3 },
      h3: { fontWeight: 800, fontSize: "1.625rem", lineHeight: 1.35 },
      h4: { fontWeight: 800, fontSize: "1.375rem", lineHeight: 1.4 },
      h5: { fontWeight: 800, fontSize: "1.2rem", lineHeight: 1.45 },
      h6: { fontWeight: 750, fontSize: "1.08rem", lineHeight: 1.5 },
      subtitle1: { fontSize: "1rem", lineHeight: 1.65 },
      subtitle2: { fontSize: ".925rem", lineHeight: 1.65 },
      body1: { fontSize: ".95rem", lineHeight: 1.85 },
      body2: { fontSize: ".875rem", lineHeight: 1.8 },
      caption: { fontSize: ".78rem", lineHeight: 1.65 },
      button: { fontSize: ".875rem", lineHeight: 1.55 },
    },
    palette: {
      mode,
      primary: { main: brand.primary, dark: brand.primaryDark, light: brand.primaryLight, contrastText: "#fff" },
      secondary: { main: brand.secondary, dark: brand.secondaryDark, contrastText: "#1a1a1a" },
      background: { default: v.background, paper: v.glass },
      divider: v.border,
      text: { primary: v.textPrimary, secondary: v.textSecondary },
    },
    shape: { borderRadius: 8 },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          ":root": buildCssVars(v),
          body: {
            backgroundColor: v.background,
            backgroundImage: v.bodyGradient,
            backgroundAttachment: "fixed",
          },
          "::selection": { backgroundColor: "rgba(75,201,192,0.28)", color: v.textPrimary },
          ":focus-visible": { outline: `2px solid ${brand.primaryLight}`, outlineOffset: 2 },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: "none",
            backgroundColor: surface.glass,
            backdropFilter: glassBlur,
            WebkitBackdropFilter: glassBlur,
            border: `1px solid ${surface.border}`,
            boxShadow: v.paperShadow,
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: { borderRadius: 10, textTransform: "none", fontWeight: 600 },
        },
        variants: [
          {
            props: { variant: "contained", color: "primary" },
            style: { boxShadow: "0 8px 24px rgba(0,96,96,0.32)" },
          },
        ],
      },
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundColor: surface.glass,
            backdropFilter: glassBlur,
            WebkitBackdropFilter: glassBlur,
            border: `1px solid ${surface.border}`,
            transition: "transform .2s ease, box-shadow .2s ease, border-color .2s ease",
            "&:hover": {
              borderColor: surface.borderStrong,
            },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            backgroundColor: v.chipBg,
            backdropFilter: "blur(8px)",
          },
          label: { fontSize: 12.5 },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { fontSize: 13.5, lineHeight: 1.75 },
          head: { fontWeight: 750, fontSize: 13 },
        },
      },
      MuiInputBase: {
        styleOverrides: { root: { fontSize: 14 } },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            transition: "background-color .18s ease, color .18s ease",
          },
        },
      },
      // مرورگرهای مبتنی بر Chromium برای فیلدهای autofill‌شده (چه با تایپ خودکار، چه
      // با پیشنهاد ذخیره‌ی مرورگر) یک پس‌زمینه‌ی آبی/زرد ثابت (معمولاً #E8F0FE) تحمیل
      // می‌کنند که هیچ ربطی به تم برنامه ندارد و با پس‌زمینه‌ی شیشه‌ای رابط کاربری
      // (glass) در تضاد است. این افکت از طریق باکس‌شادوی داخلیِ خیلی بزرگ به رنگ
      // شفاف (نه رنگ پس‌زمینه‌ی واقعی — چون فیلد outlined از اساس پس‌زمینه‌ی توپر
      // ندارد) و تاخیرانداختن transition پس‌زمینه (ترفند استاندارد رفع همین باگ
      // شناخته‌شده‌ی Chromium) خنثی می‌شود؛ حاشیه/رنگ متن دست‌نخورده می‌ماند.
      MuiOutlinedInput: {
        styleOverrides: {
          input: {
            "&:-webkit-autofill, &:-webkit-autofill:hover, &:-webkit-autofill:focus": {
              WebkitBoxShadow: "0 0 0 1000px transparent inset",
              WebkitTextFillColor: "currentColor",
              caretColor: "currentColor",
              transition: "background-color 5000s ease-in-out 0s",
            },
          },
        },
      },
    },
  });
}
