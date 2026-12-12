import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { Backdrop, Box, Button, Fade, IconButton, Modal, Paper, Skeleton, Typography } from "@mui/material";
import { CacheProvider, keyframes } from "@emotion/react";
import {
  X,
  Sparkles,
  ShoppingCart,
  LineChart,
  Wallet2,
  Wallet,
  Users,
  TrendingUp,
  Target,
  PiggyBank,
  Landmark,
  BarChart3,
  Lightbulb,
  ArrowLeftRight,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { surface, glassBlur, brand, brandGrey } from "../../app/theme/palette";
import { useAuthStore } from "../../app/store/authStore";
import { assistantApi, type AutomatedAnalysisRun, type AutomatedReport, type OverviewData } from "../../lib/api/assistantApi";
import type { AnalyticsPresentation } from "../../types/analytics";
import KpiCard from "../common/KpiCard";
import aiIcon from "../../assets/ai-icon.png";
import { plainCache } from "../../app/theme/plainCache";

const GeneratedAnalysisModal = lazy(() => import("./GeneratedAnalysisModal"));

const SOURCE_LABELS: Record<AutomatedAnalysisRun["source"], string> = {
  startup: "راه‌اندازی سامانه",
  "manual-refresh": "به‌روزرسانی دستی داده",
  watcher: "به‌روزرسانی خودکار فایل",
  "scheduled-sync": "به‌روزرسانی زمان‌بندی‌شده",
  "manual-import": "انتشار فایل جدید",
  rollback: "بازگردانی داده",
};

// «خلاصه‌ی اجرایی» — درست بعد از یک ورود موفق (نه در هر ناوبری بین صفحات، رجوع
// کنید به فلگ justLoggedIn در authStore.ts) یک‌بار باز می‌شود و از بک‌اند
// (GET /api/assistant/overview) یک تحلیل کلی/ساختاریافته می‌گیرد: چند KPI، چند
// مقایسه‌ی معنادار، و چند نکته‌ی کوتاه تحلیلی — دقیقاً همان چیزی که رئیس دفتر یک
// مدیرعامل روی میزش می‌گذارد، نه یک گزارش مفصل.

const fadeInUp = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
`;

// انتخاب آیکن هر KPI صرفاً بر اساس چند کلیدواژه‌ی رایج در «label»ی که خودِ مدل
// تولید می‌کند (نه یک enum ثابت — چون شکل دقیق KPIها هر بار می‌تواند کمی فرق کند).
// اگر هیچ‌کدام تطبیق نخورد، یک آیکن خنثی (BarChart3) استفاده می‌شود.
const KPI_ICON_RULES: [RegExp, ComponentType<{ size?: number }>][] = [
  [/فروش/, ShoppingCart],
  [/سود/, LineChart],
  [/نقدینگ/, Wallet2],
  [/مطالبات|وصول/, Wallet],
  [/پرسنل|نیرو/, Users],
  [/بازده|ROI/i, TrendingUp],
  [/بودجه|هدف/, Target],
  [/دارایی/, PiggyBank],
  [/بدهی/, Landmark],
];

function pickKpiIcon(label: string): ComponentType<{ size?: number }> {
  const hit = KPI_ICON_RULES.find(([re]) => re.test(label));
  return hit ? hit[1] : BarChart3;
}

export default function ExecutiveOverviewModal() {
  const justLoggedIn = useAuthStore((s) => s.justLoggedIn);
  const consumeJustLoggedIn = useAuthStore((s) => s.consumeJustLoggedIn);
  const setOverviewOpen = useAuthStore((s) => s.setOverviewOpen);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<AutomatedReport[]>([]);
  const [activeReport, setActiveReport] = useState<AnalyticsPresentation | null>(null);
  const [analysisMeta, setAnalysisMeta] = useState<AutomatedAnalysisRun | null>(null);
  const [analysisRefreshing, setAnalysisRefreshing] = useState(false);
  const openedForSessionRef = useRef(false);
  const pollTimerRef = useRef<number | null>(null);

  function clearPoll() {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
  }

  function applyCompletedRun(run: AutomatedAnalysisRun) {
    if (!run.overview) return;
    setData(run.overview);
    setReports(run.reports);
    setAnalysisMeta(run);
    setError(null);
  }

  async function loadFallbackOverview() {
    const response = await assistantApi.overview();
    if ("error" in response) throw new Error(response.error);
    setData(response);
    setReports([]);
    setAnalysisMeta(null);
  }

  async function load(attempt = 0) {
    if (attempt === 0) {
      clearPoll();
      setLoading(true);
      setError(null);
      setData(null);
      setReports([]);
      setAnalysisMeta(null);
    }
    try {
      const response = await assistantApi.latestAnalysis();
      const completed = response.active?.status === "completed" ? response.active : response.latestCompleted;
      if (completed?.overview) {
        applyCompletedRun(completed);
        setLoading(false);
      }

      const activeIsRunning = response.active?.status === "pending" || response.active?.status === "running";
      if (activeIsRunning && attempt < 10) {
        setAnalysisRefreshing(true);
        pollTimerRef.current = window.setTimeout(() => void load(attempt + 1), 1200);
        return;
      }

      setAnalysisRefreshing(false);
      if (!completed?.overview) await loadFallbackOverview();
      setLoading(false);
    } catch {
      setAnalysisRefreshing(false);
      try {
        await loadFallbackOverview();
        setLoading(false);
      } catch {
        setLoading(false);
        setError("دریافت خلاصه‌ی اجرایی با خطا مواجه شد؛ لطفاً دوباره امتحان کنید.");
      }
    }
  }

  // فقط زمانی که justLoggedIn تازه true شده (یعنی همین الان setSession صدا زده
  // شده) اجرا می‌شود؛ بلافاصله هم مصرفش می‌کنیم تا رندرهای بعدی همین کامپوننت
  // (مثلاً بعد از ناوبری بین صفحات، که AppLayout و این کامپوننت دوباره mount
  // نمی‌شوند) دوباره مودال را باز نکنند.
  useEffect(() => {
    if (!justLoggedIn || openedForSessionRef.current) return;
    openedForSessionRef.current = true;
    consumeJustLoggedIn();
    setData(null);
    setOpen(true);
    setOverviewOpen(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justLoggedIn]);

  useEffect(() => () => clearPoll(), []);

  // به authStore خبر می‌دهیم این مودال باز/بسته شد — تنها مصرف‌کننده‌اش حباب
  // معرفیِ دستیار هوشمند است (AssistantWidget.tsx) که با دیدن این فلگ، تا این
  // مودال باز است حبابش را نشان نمی‌دهد (رجوع کنید به کامنت overviewOpen در authStore.ts).
  function handleClose() {
    clearPoll();
    setOpen(false);
    setOverviewOpen(false);
  }

  const showComparisons = loading ? true : (data?.comparisons.length ?? 0) > 0;

  // MUI Modal در ترکیب با Fade و portal حتی با aria-hidden گاهی زیر‌درخت بسته را
  // در DOM نگه می‌داشت و pointer event صفحه/دستیار را می‌گرفت. وقتی بسته است کل
  // Module را unmount می‌کنیم تا هیچ لایه نامرئی روی صفحه باقی نماند.
  if (!open) return null;

  return (
    <CacheProvider value={plainCache}>
    <Modal
      open={open}
      onClose={handleClose}
      slots={{ backdrop: Backdrop }}
      slotProps={{ backdrop: { sx: { bgcolor: "rgba(5,5,8,0.55)", backdropFilter: "blur(4px)" } } }}
      sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: { xs: 1, sm: 2 } }}
    >
      <Fade in={open}>
        <Paper
          elevation={0}
          sx={{
            position: "relative",
            width: "100%",
            maxWidth: 880,
            maxHeight: { xs: "calc(100dvh - 16px)", sm: "88dvh" },
            display: "flex",
            flexDirection: "column",
            borderRadius: 2,
            overflow: "hidden",
            bgcolor: surface.glassStrong,
            backdropFilter: glassBlur,
            WebkitBackdropFilter: glassBlur,
            border: `1px solid ${surface.borderStrong}`,
            boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
            outline: "none",
          }}
        >
          {/* هدر */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: { xs: 1, sm: 2 },
              px: { xs: 1.5, sm: 3.5 },
              py: { xs: 1.5, sm: 2.5 },
              flexShrink: 0,
              backgroundImage: "linear-gradient(135deg, rgba(0,96,96,0.22), transparent 65%)",
              borderBottom: `1px solid ${surface.border}`,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: "13px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundImage: `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})`,
                  boxShadow: "0 6px 18px rgba(0,96,96,0.38)",
                  flexShrink: 0,
                }}
              >
                <Box component="img" src={aiIcon} alt="" sx={{ width: 24, height: 24, objectFit: "contain" }} />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" fontWeight={800} noWrap>
                  خلاصه‌ی اجرایی
                </Typography>
                <Typography variant="caption" sx={{ color: brandGrey, display: "block" }}>
                  بر پایه‌ی داده‌های زنده و محاسبات قابل‌ردیابی Mindway
                </Typography>
              </Box>
            </Box>
            <IconButton
              size="small"
              onClick={handleClose}
              aria-label="بستن خلاصه‌ی اجرایی"
              sx={{
                bgcolor: surface.glassHover,
                border: `1px solid ${surface.border}`,
                flexShrink: 0,
                "&:hover": { bgcolor: surface.borderStrong },
              }}
            >
              <X size={18} />
            </IconButton>
          </Box>

          {/* بدنه */}
          <Box sx={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", px: { xs: 2.5, sm: 3.5 }, py: 3 }}>
            {error && !loading ? (
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1.5, py: 6, textAlign: "center" }}>
                <AlertCircle size={28} color={brandGrey} />
                <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 360 }}>
                  {error}
                </Typography>
                <Button size="small" startIcon={<RefreshCw size={14} />} onClick={() => void load()} sx={{ mt: 1 }}>
                  تلاش دوباره
                </Button>
              </Box>
            ) : (
              <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
                {/* جمع‌بندی کلی — لحظه‌ی اصلی این مودال */}
                {(analysisMeta || analysisRefreshing) && (
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, alignItems: "center" }}>
                    {analysisMeta && (
                      <Typography variant="caption" color="text.secondary">
                        آخرین تحلیل خودکار: {SOURCE_LABELS[analysisMeta.source]} · {analysisMeta.mode === "hybrid" ? "مدل زبانی + محاسبات قطعی" : "موتور تحلیل قطعی"} · {new Date(analysisMeta.completedAt ?? analysisMeta.createdAt).toLocaleString("fa-IR")}
                      </Typography>
                    )}
                    {analysisRefreshing && (
                      <Typography variant="caption" sx={{ color: brand.primaryLight }}>
                        تحلیل داده تازه در حال تکمیل است…
                      </Typography>
                    )}
                  </Box>
                )}
                {loading && !data ? (
                  <Skeleton variant="rounded" height={64} sx={{ borderRadius: 1.5, bgcolor: surface.glassHover }} />
                ) : (
                  data?.summary && (
                    <Box
                      sx={{
                        p: 2.25,
                        borderRadius: 1.5,
                        backgroundImage: "linear-gradient(120deg, rgba(0,96,96,0.18), rgba(75,201,192,0.07))",
                        border: `1px solid ${surface.border}`,
                        animation: `${fadeInUp} .4s ease both`,
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 0.75 }}>
                        <Sparkles size={14} color={brand.primaryLight} />
                        <Typography variant="caption" fontWeight={700} sx={{ color: brand.primaryLight }}>
                          جمع‌بندی کلی
                        </Typography>
                      </Box>
                      <Typography variant="body1" fontWeight={700} sx={{ lineHeight: 1.8 }}>
                        {data.summary}
                      </Typography>
                    </Box>
                  )
                )}

                {/* KPIها */}
                <Box>
                  <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                    شاخص‌های کلیدی
                  </Typography>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(3, 1fr)" }, gap: 1.5 }}>
                    {loading && !data
                      ? Array.from({ length: 4 }).map((_, i) => <KpiCard key={i} title="" value="" loading />)
                      : data?.kpis.map((k, i) => (
                          <Box key={i} sx={{ animation: `${fadeInUp} .4s ease both`, animationDelay: `${i * 0.05}s` }}>
                            <KpiCard
                              title={k.label}
                              value={k.value}
                              icon={pickKpiIcon(k.label)}
                              trendPct={k.trendPct}
                              subtitle={k.trendLabel ?? undefined}
                            />
                          </Box>
                        ))}
                  </Box>
                </Box>

                {/* مقایسه‌ها */}
                {showComparisons && (
                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                      مقایسه‌های کلیدی
                    </Typography>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 1.5 }}>
                      {loading && !data
                        ? Array.from({ length: 2 }).map((_, i) => (
                            <Skeleton key={i} variant="rounded" height={104} sx={{ borderRadius: 1.5, bgcolor: surface.glassHover }} />
                          ))
                        : data?.comparisons.map((c, i) => (
                            <Box
                              key={i}
                              sx={{
                                p: 2,
                                borderRadius: 1.5,
                                bgcolor: surface.glassHover,
                                border: `1px solid ${surface.border}`,
                                animation: `${fadeInUp} .4s ease both`,
                                animationDelay: `${i * 0.05}s`,
                              }}
                            >
                              <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: "block", mb: 1 }}>
                                {c.label}
                              </Typography>
                              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                                    {c.a.label}
                                  </Typography>
                                  <Typography variant="subtitle2" fontWeight={800} sx={{ direction: "ltr", textAlign: "right" }}>
                                    {c.a.value}
                                  </Typography>
                                </Box>
                                <Box sx={{ color: brandGrey, flexShrink: 0, display: "flex", alignItems: "center" }}>
                                  <ArrowLeftRight size={14} />
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                                    {c.b.label}
                                  </Typography>
                                  <Typography variant="subtitle2" fontWeight={800} sx={{ direction: "ltr", textAlign: "right" }}>
                                    {c.b.value}
                                  </Typography>
                                </Box>
                              </Box>
                              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1, lineHeight: 1.6 }}>
                                {c.insight}
                              </Typography>
                            </Box>
                          ))}
                    </Box>
                  </Box>
                )}

                {/* نکات کلیدی */}
                <Box>
                  <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                    نکات کلیدی
                  </Typography>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    {loading && !data
                      ? Array.from({ length: 4 }).map((_, i) => (
                          <Skeleton key={i} variant="rounded" height={40} sx={{ borderRadius: 1.25, bgcolor: surface.glassHover }} />
                        ))
                      : data?.highlights.map((h, i) => (
                          <Box
                            key={i}
                            sx={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 1,
                              p: 1.25,
                              borderRadius: 1.25,
                              bgcolor: surface.glassHover,
                              borderInlineStart: `3px solid ${brand.primary}`,
                              animation: `${fadeInUp} .4s ease both`,
                              animationDelay: `${i * 0.05}s`,
                            }}
                          >
                            <Lightbulb size={15} color={brand.secondary} style={{ flexShrink: 0, marginTop: 2 }} />
                            <Typography variant="body2" sx={{ lineHeight: 1.7 }}>
                              {h}
                            </Typography>
                          </Box>
                        ))}
                  </Box>
                </Box>

                {reports.length > 0 && (
                  <Box>
                    <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1.25 }}>
                      گزارش‌های آماده پس از آخرین به‌روزرسانی
                    </Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                      {reports.map((report) => (
                        <Button key={report.key} size="small" variant="outlined" onClick={() => setActiveReport(report.presentation)}>
                          {report.title}
                        </Button>
                      ))}
                    </Box>
                  </Box>
                )}
              </Box>
            )}
          </Box>
        </Paper>
      </Fade>
    </Modal>
    {activeReport && (
      <Suspense fallback={null}>
        <GeneratedAnalysisModal open presentation={activeReport} onClose={() => setActiveReport(null)} />
      </Suspense>
    )}
    </CacheProvider>
  );
}
