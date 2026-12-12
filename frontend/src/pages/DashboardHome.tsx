import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, Paper, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { AlertTriangle, Award, Info, ShoppingCart, Target, Trophy, Users2, Wallet } from "lucide-react";
import KpiCard from "../components/common/KpiCard";
import RankedListCard from "../components/common/RankedListCard";
import ChartCard from "../components/charts/ChartCard";
import GenericDonut from "../components/charts/GenericDonut";
import MonthlyYearChart from "../components/management/MonthlyYearChart";
import MetricHorizontalBarChart from "../components/management/MetricHorizontalBarChart";
import SalesTargetComboChart from "../components/management/SalesTargetComboChart";
import { useGlobalFilters } from "../app/store/filtersStore";
import { managementApi, type ManagementDashboard } from "../lib/api/managementApi";
import { formatCompactRial, formatInt, formatPercent } from "../lib/format";
import { surface } from "../app/theme/palette";
import { useAuthStore } from "../app/store/authStore";
import PersonalWorkspace from "../components/management/PersonalWorkspace";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const TEA = { deep: "#006060", leaf: "#4BC9C0", gold: "#D4A24C", danger: "#E0645A", mist: "#5A9BD5" };

function periodLabel(period: { year: number; month: number } | null | undefined) {
  return period ? `${MONTHS[period.month - 1]} ${period.year}` : "بدون دوره";
}

function rankItems(rows: { name: string; value: string; subtitle?: string }[]) {
  return rows.slice(0, 7).map((row) => ({ key: row.name, name: row.name, value: row.value, subtitle: row.subtitle }));
}

export default function DashboardHome() {
  const canReadPnl = useAuthStore((state) => state.user?.permissions.includes("pnl:read") ?? false);
  const selectedYears = useGlobalFilters((state) => state.years);
  const selectedMonths = useGlobalFilters((state) => state.months);
  const [data, setData] = useState<ManagementDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [salesMetric, setSalesMetric] = useState<"qty" | "amount">("qty");
  const [centerMetric, setCenterMetric] = useState<"qty" | "amount">("qty");
  const query = useMemo(
    () => ({ years: selectedYears.map(Number), months: selectedMonths.map(Number) }),
    [selectedYears, selectedMonths],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    managementApi.dashboard(query)
      .then((response) => { if (active) setData(response); })
      .catch(() => { if (active) setError("داده‌های گزارش مدیریتی بارگذاری نشد. ابتدا به‌روزرسانی داده تیشاپ را اجرا کنید."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query]);

  const years = [1405, 1404, 1403];
  const centerRows = data?.charts.centerShare ?? [];
  const centerValues = centerRows.map((row) => centerMetric === "qty" ? row.qty ?? 0 : row.netAmount ?? 0);
  const formatter = centerMetric === "qty" ? formatInt : formatCompactRial;

  return (
    <Box sx={{ pb: 5 }}>
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2.5, md: 3.5 }, mb: 2.5, borderRadius: 1,
          background: "rgba(0,96,96,.15)",
          borderColor: "rgba(75,201,192,.28)", position: "relative", overflow: "hidden",
        }}
      >
        <Box sx={{ position: "absolute", width: 220, height: 220, borderRadius: "50%", bgcolor: "rgba(0,96,96,.18)", filter: "blur(55px)", left: -70, top: -110 }} />
        <Box sx={{ position: "relative", display: "flex", justifyContent: "space-between", gap: 2, flexWrap: "wrap", alignItems: "flex-end" }}>
          <Box>
            <Typography variant="h4" fontWeight={900} sx={{ mb: 0.75 }}>گزارش مدیریتی</Typography>
            <Typography variant="body2" color="text.secondary">نمای یکپارچه فروش، مطالبات و عملکرد شبکه فروش تیشاپ</Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Chip size="small" label={`آخرین فروش: ${periodLabel(data?.periods.sales)}`} sx={{ bgcolor: "rgba(75,201,192,.13)" }} />
            {canReadPnl && <Chip size="small" label={`آخرین سود و زیان: ${periodLabel(data?.periods.pnl)}`} sx={{ bgcolor: "rgba(212,162,76,.13)" }} />}
          </Box>
        </Box>
      </Paper>

      {error && <Alert severity="error" sx={{ mb: 2.5 }}>{error}</Alert>}
      <PersonalWorkspace />

      <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, borderRadius: 1, borderInlineStart: `4px solid ${TEA.deep}` }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
          <Target size={18} color={TEA.leaf} />
          <Typography variant="subtitle1" fontWeight={850}>تحلیل کلی روند سازمان</Typography>
        </Box>
        <Box sx={{ display: "grid", gap: 1 }}>
          {(data?.narrative ?? []).map((line, index) => (
            <Box key={line} sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
              <Box sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: index === 0 ? TEA.leaf : index === 1 ? TEA.gold : TEA.mist, mt: 0.8, flexShrink: 0 }} />
              <Typography variant="body2">{line}</Typography>
            </Box>
          ))}
          {!data && !error && <Typography variant="body2" color="text.secondary">در حال محاسبه تحلیل مدیریتی…</Typography>}
        </Box>
      </Paper>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,1fr)", lg: "repeat(5,minmax(0,1fr))" }, gap: 1.5, mb: 3 }}>
        <KpiCard title="جمع فروش ریالی" value={formatCompactRial(data?.headline.salesAmount)} trendPct={data?.headline.salesGrowthPct} sparkline={data?.headline.salesSparkline} loading={loading} icon={ShoppingCart} subtitle="رشد آخرین ماه" />
        <KpiCard title="جمع فروش تعدادی" value={`${formatInt(data?.headline.salesQty)} عدد`} trendPct={data?.headline.qtyGrowthPct} sparkline={data?.headline.qtySparkline} loading={loading} icon={ShoppingCart} subtitle="رشد آخرین ماه" />
        <KpiCard title="کل مانده پرداخت‌نشده" value={formatCompactRial(data?.headline.totalUnpaid)} loading={loading} icon={Wallet} subtitle="مانده فاکتورهای انتخاب‌شده" />
        {canReadPnl && <KpiCard title="سود و زیان خالص آخرین ماه" value={formatCompactRial(data?.headline.netProfit)} trendPct={data?.headline.netProfitGrowthPct} sparkline={data?.headline.netProfitSparkline} loading={loading} icon={Award} subtitle={periodLabel(data?.periods.pnl)} />}
        {canReadPnl && <KpiCard title="جمع کل هزینه‌های آخرین ماه" value={formatCompactRial(data?.headline.expenses)} trendPct={data?.headline.expenseGrowthPct} sparkline={data?.headline.expenseSparkline} loading={loading} icon={Wallet} subtitle={periodLabel(data?.periods.pnl)} />}
      </Box>

      <Typography variant="subtitle1" fontWeight={850} sx={{ mb: 1.25 }}>شاخص‌های کلیدی عملکرد</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,1fr)", md: "repeat(3,1fr)", xl: "repeat(5,1fr)" }, gap: 1.5, mb: 3 }}>
        {canReadPnl && <KpiCard title="سود ناخالص" value={formatCompactRial(data?.kpis.grossProfit)} loading={loading} />}
        <KpiCard title="سرانه فروش هر کارمند فروش" value={formatCompactRial(data?.kpis.salesPerEmployee)} subtitle="مبنای ثابت: ۱۳ نفر" loading={loading} />
        <KpiCard title="نرخ وصول مطالبات" value={formatPercent(data?.kpis.collectionRatePct)} loading={loading} />
        <KpiCard title="میانگین ارزش فاکتور (AOV)" value={formatCompactRial(data?.kpis.aov)} loading={loading} />
        <KpiCard title="وابستگی ۵ مشتری اول هورکا" value={formatPercent(data?.kpis.horecaConcentrationPct)} loading={loading} />
        <KpiCard title="وابستگی ۵ مشتری اول ریتیل" value={formatPercent(data?.kpis.retailConcentrationPct)} loading={loading} />
        <KpiCard title="DSO موزون" value={data?.kpis.dsoDays == null ? "—" : `${formatInt(data.kpis.dsoDays)} روز`} loading={loading} />
        <KpiCard title="نرخ رشد مشتریان جدید" value={formatPercent(data?.kpis.customerGrowthPct)} loading={loading} />
        <KpiCard title="نرخ بازگشت مشتری" value={formatPercent(data?.kpis.repeatPurchaseRatePct)} subtitle="حداقل دو خرید در دوره" loading={loading} />
      </Box>

      <ChartCard
        title="فروش ماهانه به تفکیک سال"
        height={285}
        loading={loading}
        action={
          <ToggleButtonGroup size="small" exclusive value={salesMetric} onChange={(_, value) => value && setSalesMetric(value)}>
            <ToggleButton value="qty">تعدادی</ToggleButton><ToggleButton value="amount">ریالی</ToggleButton>
          </ToggleButtonGroup>
        }
      >
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "repeat(3,1fr)" }, gap: 1, height: "100%" }}>
          {years.map((year) => (
            <Box key={year} sx={{ minWidth: 0, borderInlineEnd: { lg: year === 1403 ? "none" : `1px solid ${surface.border}` }, pr: { lg: year === 1403 ? 0 : 1 } }}>
              <Typography variant="caption" fontWeight={800} color="text.secondary">سال {year}</Typography>
              <Box sx={{ height: 250 }}><MonthlyYearChart rows={data?.charts.monthlySales ?? []} year={year} metric={salesMetric} /></Box>
            </Box>
          ))}
        </Box>
      </ChartCard>

      <Box sx={{ mt: 2 }}>
        <ChartCard
          title="سهم هر مرکز فروش از فروش"
          height={360}
          loading={loading}
          empty={!centerRows.length}
          action={
            <ToggleButtonGroup size="small" exclusive value={centerMetric} onChange={(_, value) => value && setCenterMetric(value)}>
              <ToggleButton value="qty">تعدادی</ToggleButton><ToggleButton value="amount">ریالی</ToggleButton>
            </ToggleButtonGroup>
          }
        >
          <MetricHorizontalBarChart labels={centerRows.map((row) => row.name)} values={centerValues} formatter={formatter} />
        </ChartCard>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "repeat(2,1fr)" }, gap: 2, mt: 2 }}>
        <Box sx={{ gridColumn: { xl: "1 / -1" } }}>
          <ChartCard title={`وضعیت کلی مراکز فروش (${periodLabel(data?.periods.targets)})`} height={390} loading={loading} empty={!data?.charts.branches.length}>
            <SalesTargetComboChart rows={data?.charts.branches ?? []} />
          </ChartCard>
        </Box>
        <ChartCard title="وضعیت کلی ویزیتورها" height={390} loading={loading} empty={!data?.charts.visitors.length}>
          <SalesTargetComboChart rows={data?.charts.visitors ?? []} />
        </ChartCard>
        <ChartCard
          title="وضعیت کلی صندوق‌داران"
          height={390}
          loading={loading}
          empty={!data?.charts.cashiers.length}
          emptyMessage="دوره مشترکی بین فروش صندوق‌داران و تارگت‌های ثبت‌شده وجود ندارد."
        >
          <SalesTargetComboChart rows={data?.charts.cashiers ?? []} />
        </ChartCard>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "repeat(2,1fr)" }, gap: 2, mt: 2 }}>
        <ChartCard title="ده کالای پرفروش براساس تعداد" height={340} loading={loading} empty={!data?.charts.topProducts.length}>
          <GenericDonut labels={(data?.charts.topProducts ?? []).map((row) => row.name)} values={(data?.charts.topProducts ?? []).map((row) => row.value ?? 0)} valueFormatter={formatInt} />
        </ChartCard>
        <ChartCard title="فروش تعدادی گروه کالا" height={340} loading={loading} empty={!data?.charts.productGroups.length}>
          <GenericDonut labels={(data?.charts.productGroups ?? []).map((row) => row.name)} values={(data?.charts.productGroups ?? []).map((row) => row.value ?? 0)} valueFormatter={formatInt} />
        </ChartCard>
      </Box>

      <Typography variant="subtitle1" fontWeight={850} sx={{ mt: 3, mb: 1.25 }}>رتبه‌بندی عملکرد شبکه فروش</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,1fr)", xl: "repeat(4,1fr)" }, gap: 1.5 }}>
        {canReadPnl && <RankedListCard title="ویزیتورهای پرسود" icon={Trophy} iconColor={TEA.leaf} loading={loading} items={rankItems((data?.rankings.profitableVisitors ?? []).map((row) => ({ name: row.name, value: formatCompactRial(row.profit), subtitle: `فروش ${formatCompactRial(row.netSales)}` })))} />}
        <RankedListCard title="ویزیتورهای برتر تحقق تارگت" icon={Target} iconColor={TEA.mist} loading={loading} items={rankItems((data?.rankings.targetVisitors ?? []).filter((row) => row.achievementPct != null).map((row) => ({ name: row.name, value: formatPercent(row.achievementPct), subtitle: `${formatInt(row.qty)} از ${formatInt(row.targetQty)}` })))} />
        {canReadPnl && <RankedListCard title="صندوق‌داران پرسود" icon={Award} iconColor={TEA.gold} loading={loading} items={rankItems((data?.rankings.profitableCashiers ?? []).map((row) => ({ name: row.name, value: formatCompactRial(row.profit), subtitle: `فروش ${formatCompactRial(row.netSales)}` })))} />}
        <RankedListCard
          title="صندوق‌داران برتر تحقق تارگت"
          icon={Users2}
          iconColor={TEA.deep}
          loading={loading}
          emptyText="دوره مشترکی بین فروش صندوق‌داران و تارگت‌های ثبت‌شده وجود ندارد."
          items={rankItems((data?.rankings.targetCashiers ?? []).filter((row) => row.achievementPct != null).map((row) => ({ name: row.name, value: formatPercent(row.achievementPct), subtitle: `${formatInt(row.qty)} از ${formatInt(row.targetQty)}` })))}
        />
      </Box>

      <Paper elevation={0} sx={{ mt: 3, p: 2.5, borderRadius: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
          <AlertTriangle size={18} color={TEA.gold} />
          <Typography variant="subtitle1" fontWeight={850}>هشدارهای مدیریتی</Typography>
        </Box>
        <Box sx={{ display: "grid", gap: 1 }}>
          {(data?.alerts ?? []).map((alert) => (
            <Box key={`${alert.title}-${alert.detail}`} sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, p: 1.25, borderRadius: 1, bgcolor: alert.severity === "critical" ? "rgba(224,100,90,.10)" : alert.severity === "warning" ? "rgba(212,162,76,.10)" : surface.glassHover }}>
              {alert.severity === "notice" ? <Info size={16} color={TEA.mist} /> : <AlertTriangle size={16} color={alert.severity === "critical" ? TEA.danger : TEA.gold} />}
              <Box><Typography variant="body2" fontWeight={800}>{alert.title}</Typography><Typography variant="caption" color="text.secondary">{alert.detail}</Typography></Box>
            </Box>
          ))}
        </Box>
      </Paper>
    </Box>
  );
}
