import { Box, Typography, IconButton, Tooltip, Avatar, Chip } from "@mui/material";
import { RefreshCw, LogOut, Menu, Sun, Moon, AlertTriangle, User } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuthStore } from "../../app/store/authStore";
import { useEtlMetaStore } from "../../app/store/etlMetaStore";
import { useThemeModeStore } from "../../app/store/themeModeStore";
import { useNavigate } from "react-router-dom";
import { surface, glassBlur, brand } from "../../app/theme/palette";
import HelpDialog from "./HelpDialog";
import LiveClock from "./LiveClock";

const MODULE_LABEL_FA: Record<string, string> = {
  sales: "فروش",
  receivables: "مانده مطالبات",
  pnl: "سود و زیان",
  hr: "پرسنل",
  targets: "تارگت",
  inventory: "انبار",
};

const iconBtnSx = {
  width: { xs: 36, lg: 32 },
  height: { xs: 36, lg: 32 },
  bgcolor: surface.glassHover,
  border: `1px solid ${surface.border}`,
  "&:hover": { bgcolor: surface.borderStrong },
};

// هر ۳۰ ثانیه یک‌بار وضعیت آخرین اجرای ETLها را می‌گیرد تا اگر واچرِ خودکار (نه
// فقط دکمه‌ی دستی) یک ماژول را fail کند، بدون نیاز به کلیک کاربر روی صفحه دیده شود.
const STATUS_POLL_MS = 30_000;

interface Props {
  onOpenMobileMenu: () => void;
}

export default function Header({ onOpenMobileMenu }: Props) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const { fetchMeta, fetchStatus, refresh, refreshing, latestUpdateJalali, failedModules, lastRunStatus } =
    useEtlMetaStore();
  const { mode, toggleMode } = useThemeModeStore();
  const [refreshError, setRefreshError] = useState(false);

  useEffect(() => {
    const update = () => {
      if (document.hidden) return;
      void fetchMeta().catch(() => undefined);
      void fetchStatus();
    };
    update();
    const timer = setInterval(update, STATUS_POLL_MS);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [fetchMeta, fetchStatus]);

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  async function handleRefresh() {
    setRefreshError(false);
    const ok = await refresh();
    if (!ok) setRefreshError(true);
  }

  const lastUpdate = latestUpdateJalali();
  const failed = failedModules();
  // انتهای traceback پایتون (نه ابتدایش) نشان داده می‌شود چون نوع/پیام واقعی خطا
  // همیشه آخرین خط traceback است؛ ابتدای آن فقط مسیر فایل‌ها را نشان می‌دهد.
  const failedTooltip = failed
    .map((m) => `${MODULE_LABEL_FA[m] ?? m}: ${lastRunStatus[m]?.error?.trim().slice(-300) || "خطای نامشخص"}`)
    .join("\n\n");

  return (
    <Box
      component="header"
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", lg: "minmax(0, 1fr) auto minmax(0, 1fr)" },
        gridTemplateAreas: { xs: '"tools account" "status status"', md: '"tools account" "status clock"', lg: '"tools clock account"' },
        alignItems: "center",
        px: { xs: 1.25, sm: 3 },
        py: { xs: 1, lg: 2 },
        position: "sticky",
        top: 0,
        zIndex: 1,
        bgcolor: surface.glass,
        backdropFilter: glassBlur,
        WebkitBackdropFilter: glassBlur,
        borderBottom: `1px solid ${surface.border}`,
        columnGap: 1,
        rowGap: 0.75,
      }}
    >
      <Box sx={{ gridArea: "tools", display: { xs: "contents", lg: "flex" }, alignItems: "center", gap: 1, minWidth: 0 }}>
        <Box sx={{ gridArea: "tools", display: "flex", alignItems: "center", gap: { xs: 0.5, sm: 1 }, flexShrink: 0 }}>
          <IconButton onClick={onOpenMobileMenu} size="small" sx={iconBtnSx} aria-label="باز کردن منوی اصلی">
            <Menu size={18} />
          </IconButton>
          <Tooltip title={refreshing ? "در حال بروزرسانی… ممکن است تا ۲ دقیقه طول بکشد" : "بروزرسانی داده‌ها"}>
            <span>
              <IconButton onClick={handleRefresh} disabled={refreshing} size="small" sx={iconBtnSx} aria-label="بروزرسانی داده‌ها">
                <RefreshCw size={16} className={refreshing ? "spin" : ""} />
              </IconButton>
            </span>
          </Tooltip>
          <HelpDialog />
        </Box>
        <Box sx={{ gridArea: "status", display: "flex", alignItems: "center", minWidth: 0, gap: 0.75 }}>
          <Chip
            size="small"
            color={refreshError ? "error" : "default"}
            label={
              refreshError
                ? "خطا در بروزرسانی"
                : refreshing
                  ? "در حال بروزرسانی…"
                  : lastUpdate
                    ? `بروزرسانی: ${lastUpdate}`
                    : "بروزرسانی: نامشخص"
            }
            sx={{
              color: "text.secondary",
              border: `1px solid ${surface.border}`,
              minWidth: 0,
              flexShrink: { xs: 0, lg: 1 },
              maxWidth: { xs: failed.length ? "67%" : "100%", lg: "100%" },
              height: { xs: 20, lg: 24 },
            }}
          />
          {failed.length > 0 && (
            <Tooltip title={<Box sx={{ whiteSpace: "pre-line" }}>{failedTooltip}</Box>}>
              <Chip
                size="small"
                color="error"
                icon={<AlertTriangle size={14} />}
                label={`خطای بروزرسانی: ${failed.map((m) => MODULE_LABEL_FA[m] ?? m).join("، ")}`}
                sx={{
                  fontWeight: 700,
                  minWidth: 0,
                  maxWidth: { xs: "58%", lg: 24, xl: 160 },
                  height: { xs: 20, lg: 24 },
                  "& .MuiChip-label": { display: { lg: "none", xl: "block" } },
                  "& .MuiChip-icon": { m: { lg: 0.5, xl: undefined } },
                }}
              />
            </Tooltip>
          )}
        </Box>
      </Box>

      <LiveClock />

      <Box sx={{ gridArea: "account", justifySelf: "end", display: "flex", alignItems: "center", gap: { xs: 0.5, sm: 1.5 }, minWidth: 0, maxWidth: "100%" }}>
        <Box sx={{ textAlign: "left", display: { xs: "none", sm: "block" }, minWidth: 0 }}>
          <Typography variant="caption" color="text.secondary" display="block" noWrap title={user?.displayRole}>
            {user?.displayRole}
          </Typography>
        </Box>
        <Avatar
          sx={{
            width: 38,
            height: 38,
            flexShrink: 0,
            display: { xs: "none", sm: "flex" },
            backgroundColor: brand.primary,
            border: `1px solid ${surface.borderStrong}`,
            color: "#fff",
          }}
        >
          <User size={18} />
        </Avatar>
        <Tooltip title={mode === "dark" ? "حالت روشن" : "حالت تیره"}>
          <IconButton size="small" onClick={toggleMode} sx={iconBtnSx} aria-label={mode === "dark" ? "حالت روشن" : "حالت تیره"}>
            {mode === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </IconButton>
        </Tooltip>
        <Tooltip title="خروج">
          <IconButton
            size="small"
            onClick={handleLogout}
            aria-label="خروج"
            sx={{
              ...iconBtnSx,
              "&:hover": { bgcolor: "rgba(0,96,96,0.18)", borderColor: brand.primaryLight },
            }}
          >
            <LogOut size={16} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}
