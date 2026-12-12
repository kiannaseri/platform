import { Box, type SxProps, type Theme } from "@mui/material";
import wordmarkWhite from "../../assets/teashop-wordmark-white.png";
import wordmarkBlack from "../../assets/teashop-wordmark-black.jpg";

interface Props {
  tone?: "light" | "dark";
  decorative?: boolean;
  sx?: SxProps<Theme>;
}

// فایل‌های رسمی لوگو مربع و دارای فضای منفی زیادی هستند. این قاب فقط با CSS
// همان فایل را crop می‌کند؛ نسبت، فرم و رنگ لوگو هیچ تغییری نمی‌کند.
export default function BrandWordmark({ tone = "light", decorative = false, sx }: Props) {
  return (
    <Box
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "TEASHOP"}
      aria-hidden={decorative || undefined}
      sx={{
        position: "relative",
        width: 150,
        height: 32,
        overflow: "hidden",
        flexShrink: 0,
        ...sx,
      }}
    >
      <Box
        component="img"
        src={tone === "light" ? wordmarkWhite : wordmarkBlack}
        alt=""
        draggable={false}
        sx={{
          position: "absolute",
          // کمی فضای امن در دو سوی لوگو نگه می‌داریم تا T و P در هیچ اندازه‌ای
          // بریده نشوند، در حالی که فضای سفید زیاد فایل مربع همچنان نمایش داده نمی‌شود.
          width: "132%",
          height: "auto",
          maxWidth: "none",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          // فایل رسمی پس‌زمینه مشکی/سفید دارد. blend mode همان پس‌زمینه را
          // از نظر بصری حذف می‌کند و فقط خود wordmark را نگه می‌دارد.
          mixBlendMode: tone === "light" ? "screen" : "multiply",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
    </Box>
  );
}
