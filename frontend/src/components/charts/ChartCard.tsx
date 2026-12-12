import { Paper, Typography, Box, Skeleton, Chip, IconButton, Tooltip, Dialog, DialogTitle, DialogContent, useMediaQuery, useTheme } from "@mui/material";
import { Maximize2, Expand, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { surface } from "../../app/theme/palette";

interface Props {
  title: string;
  height?: number;
  children: ReactNode;
  action?: ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyMessage?: string;
  onDrillDown?: () => void;
  maximizable?: boolean;
}

export default function ChartCard({
  title,
  height = 320,
  children,
  action,
  loading,
  empty,
  emptyMessage = "داده‌ای برای نمایش نیست",
  onDrillDown,
  maximizable = true,
}: Props) {
  const [maximized, setMaximized] = useState(false);
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const canMaximize = maximizable && !loading && !empty;

  return (
    <>
      <Paper
        elevation={0}
        sx={{
          p: { xs: 1.5, sm: 2.5 },
          minWidth: 0,
          borderRadius: 1,
          height: "100%",
          transition: "border-color .2s ease",
          "&:hover": { borderColor: surface.borderStrong },
          "&:hover .drilldown-hint": { opacity: 1 },
        }}
      >
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
          <Typography variant="subtitle1" fontWeight={750} sx={{ fontSize: 16, lineHeight: 1.55, flex: "1 1 12rem", minWidth: 0, overflowWrap: "anywhere" }}>
            {title}
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.5, minWidth: 0 }}>
            {action}
            {onDrillDown && !loading && !empty && (
              <Chip
                className="drilldown-hint"
                size="small"
                icon={<Maximize2 size={12} />}
                label="جزئیات"
                onClick={onDrillDown}
                sx={{
                  opacity: 1,
                  "@media (hover: hover) and (pointer: fine)": { opacity: 0 },
                  "&.Mui-focusVisible": { opacity: 1 },
                  transition: "opacity .18s ease",
                  cursor: "pointer",
                  height: 22,
                  fontSize: 12,
                  bgcolor: surface.glassHover,
                  "&:hover": { bgcolor: "rgba(75,201,192,0.16)" },
                }}
              />
            )}
            {canMaximize && (
              <Tooltip title="بزرگ‌نمایی نمودار">
                <IconButton
                  size="small"
                  aria-label="بزرگ‌نمایی نمودار"
                  onClick={() => setMaximized(true)}
                  sx={{
                    color: "text.secondary",
                    width: { xs: 34, sm: 26 },
                    height: { xs: 34, sm: 26 },
                    "&:hover": { color: "text.primary", bgcolor: surface.glassHover },
                  }}
                >
                  <Expand size={15} />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>
        <Box
          onClick={onDrillDown && !loading && !empty ? onDrillDown : undefined}
          sx={{ height: { xs: Math.min(height, 350), sm: height }, minWidth: 0, position: "relative", cursor: onDrillDown && !loading && !empty ? "pointer" : "default" }}
        >
          {loading ? (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, justifyContent: "center", height: "100%" }}>
              <Skeleton variant="rounded" height="40%" sx={{ bgcolor: surface.glassHover, borderRadius: 1 }} />
              <Skeleton variant="rounded" height="25%" sx={{ bgcolor: surface.glassHover, borderRadius: 1 }} />
              <Skeleton variant="rounded" height="20%" sx={{ bgcolor: surface.glassHover, borderRadius: 1 }} />
            </Box>
          ) : empty ? (
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: "100%",
                color: "text.secondary",
              }}
            >
              <Typography variant="body2">{emptyMessage}</Typography>
            </Box>
          ) : (
            // قبلاً اینجا با MUI Fade (بر پایه‌ی react-transition-group) پیچیده شده
            // بود؛ در ترکیب با StrictMode گاهی ترنزیشن هیچ‌وقت به opacity:1 نمی‌رسید
            // و کل نمودار (حلقه‌ی دونات/ستون‌های بار) نامرئی می‌ماند — یک باگ واقعی و
            // تکرارپذیر، نه فقط یک انیمیشن ناقص. رندر مستقیم این ریسک را کلاً حذف می‌کند.
            <Box sx={{ height: "100%" }}>{children}</Box>
          )}
        </Box>
      </Paper>
      {canMaximize && (
        <Dialog
          open={maximized}
          onClose={() => setMaximized(false)}
          maxWidth="lg"
          fullWidth
          fullScreen={fullScreen}
          slotProps={{
            paper: {
              sx: {
                bgcolor: { xs: "background.default", sm: surface.glassStrong },
                backgroundImage: "none",
                borderRadius: { xs: 0, sm: 1 },
                border: `1px solid ${surface.border}`,
              },
            },
          }}
        >
          <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: { xs: 1.5, sm: 3 }, pb: 1 }}>
            <Typography component="span" variant="h6" fontWeight={800} sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {title}
            </Typography>
            <IconButton aria-label="بستن نمودار" onClick={() => setMaximized(false)}>
              <X size={18} />
            </IconButton>
          </DialogTitle>
          <DialogContent sx={{ px: { xs: 1.5, sm: 3 }, pb: { xs: 1.5, sm: 3 }, minWidth: 0 }}>
            <Box sx={{ height: { xs: "100%", sm: "72dvh" }, minHeight: 190, pt: 1 }}>{maximized && children}</Box>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
