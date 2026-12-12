import { useState } from "react";
import { Box, Typography } from "@mui/material";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";
import GlobalFilterBar from "./GlobalFilterBar";
import AssistantWidget from "../assistant/AssistantWidget";
import ExecutiveOverviewModal from "../assistant/ExecutiveOverviewModal";
import { useEtlMetaStore } from "../../app/store/etlMetaStore";
import { useAuthStore } from "../../app/store/authStore";
import { brandGrey } from "../../app/theme/palette";

// همه‌ی ماژول‌های تحلیلی تیشاپ، مطابق قرارداد گزارش‌ها، فیلتر سال و ماه دارند.
const FILTER_AWARE_PATHS = new Set([
  "/", "/sales", "/ecommerce", "/basket-analysis", "/targets", "/marketer-scorecard",
  "/customers-horeca", "/customer-club", "/receivables", "/pnl",
]);
const YEAR_MONTH_ONLY_PATHS = new Set([
  "/", "/sales", "/ecommerce", "/basket-analysis", "/targets",
  "/customers-horeca", "/customer-club", "/receivables", "/pnl",
]);

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const dataRevision = useEtlMetaStore((state) => state.dataRevision);
  const canChat = useAuthStore((state) => state.user?.permissions.includes("assistant:use") ?? false);
  const canReadDashboard = useAuthStore((state) => state.user?.permissions.includes("dashboard:read") ?? false);
  const liveReport = FILTER_AWARE_PATHS.has(location.pathname)
    || ["/sales-scorecards", "/forecast", "/alerts", "/scenario-planner", "/data-health"].includes(location.pathname);
  const showFilterBar = canReadDashboard && FILTER_AWARE_PATHS.has(location.pathname);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh", width: "100%" }}>
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <Header onOpenMobileMenu={() => setMenuOpen(true)} />
      {showFilterBar && <GlobalFilterBar yearMonthOnly={YEAR_MONTH_ONLY_PATHS.has(location.pathname)} />}
      <Box component="main" sx={{ p: { xs: 1.5, sm: 3 }, flexGrow: 1, minWidth: 0 }}>
        <Outlet key={liveReport ? dataRevision : undefined} />
      </Box>
      <Box
        component="footer"
        sx={{
          textAlign: "center",
          py: 2,
          flexShrink: 0,
        }}
      >
        <Typography variant="caption" sx={{ color: brandGrey, opacity: 0.8, letterSpacing: 0.2 }}>
          TEASHOP — هوش مدیریتی Mindway
        </Typography>
      </Box>
      {canChat && <AssistantWidget />}
      {canReadDashboard && <ExecutiveOverviewModal />}
    </Box>
  );
}
