import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Grid, Tab, Tabs } from "@mui/material";
import { BadgeDollarSign, Banknote, Calculator, CircleDollarSign, Percent, Receipt, TrendingUp, Users } from "lucide-react";
import { useGlobalFilters, PERSIAN_MONTHS } from "../../app/store/filtersStore";
import { tshopInsightsApi } from "../../lib/api/tshopInsightsApi";
import { formatCompactRial, formatPercent } from "../../lib/format";
import KpiCard from "../../components/common/KpiCard";
import ChartCard from "../../components/charts/ChartCard";
import GenericDonut from "../../components/charts/GenericDonut";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightMultiSeriesChart from "../../components/insights/InsightMultiSeriesChart";
import InsightScatterChart from "../../components/insights/InsightScatterChart";
import InsightDataTable from "../../components/insights/InsightDataTable";

interface PnlBreakdown { name: string; netSales: number; grossProfit: number; netProfit: number; grossMarginPct: number; netMarginPct: number }
interface PnlResponse {
  qualityWarnings?: { code: string; period: string; differenceRial: number; message: string }[];
  source: { summary: string; detail: string };
  coverage: { summary: { minDate: string; maxDate: string }; detail: { minDate: string; maxDate: string } };
  filters: { centers: string[]; employees: string[] };
  period: { year: number; month: number } | null;
  kpis: { grossSales: number; netSales: number; cogs: number; grossProfit: number; payroll: number; totalExpenses: number; totalCost?: number; netProfit: number; grossMarginPct: number; netMarginPct: number; payrollToSalesPct: number; expenseToSalesPct: number };
  monthly: { year: number; month: number; netSales: number; grossProfit: number; netProfit: number; payroll: number; expenses: number }[];
  expenseBreakdown: { item: string; amount: number }[];
  byCenter: PnlBreakdown[]; byPerson: PnlBreakdown[]; byProductTop: PnlBreakdown[]; byProductBottom: PnlBreakdown[]; byCustomer: PnlBreakdown[];
}

export default function PnlPage() {
  const { years, months } = useGlobalFilters();
  const [centers, setCenters] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [tab, setTab] = useState(0);
  const [data, setData] = useState<PnlResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.pnl<PnlResponse>({ years, months, centers, employees }).then(setData).finally(() => setLoading(false));
  }, [years, months, centers, employees]);
  const labels = useMemo(() => data?.monthly.map((r) => `${PERSIAN_MONTHS[r.month - 1]?.label} ${r.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="سود و زیان" description="صورت سود و زیان کلی و تحلیل سودآوری مرکز، فروشنده، محصول و مشتری" source={data ? `${data.source.summary} + ${data.source.detail}` : "منابع سود و زیان TSAP"} coverage={data?.coverage.summary} />
      <InsightFilters filters={[
        { label: "مرکز فروش", options: data?.filters.centers ?? [], value: centers, onChange: setCenters },
        { label: "کارمند فروش", options: data?.filters.employees ?? [], value: employees, onChange: setEmployees },
      ]} />
      <Alert severity="info" sx={{ mb: 2 }}>سود و زیان کلی تا {data?.coverage.summary.maxDate ?? "—"} و جزئیات محصول/فرد/مشتری فقط برای {data?.coverage.detail.minDate ?? "—"} تا {data?.coverage.detail.maxDate ?? "—"} در منبع موجود است.</Alert>
      {data?.qualityWarnings?.map(warning => <Alert key={`${warning.period}-${warning.code}`} severity="warning" sx={{ mb: 2 }}>{warning.message} اختلاف: {formatCompactRial(warning.differenceRial)}.</Alert>)}
      <Tabs value={tab} onChange={(_, value) => setTab(value)} aria-label="بخش‌های سود و زیان"
        sx={{ mb: 2, "& .MuiTab-root": { flex: { xs: 1, sm: "initial" }, minWidth: 0, px: { xs: 1, sm: 2 }, whiteSpace: "normal" } }}>
        <Tab label="صورت سود و زیان کلی" /><Tab label="تحلیل تفصیلی سودآوری" /></Tabs>
      {tab === 0 ? <>
        <Grid container spacing={1.5} sx={{ mb: 2 }}>
          {[
            ["فروش ناخالص", formatCompactRial(data?.kpis.grossSales), Receipt],
            ["فروش خالص", formatCompactRial(data?.kpis.netSales), BadgeDollarSign],
            ["بهای تمام‌شده", formatCompactRial(data?.kpis.cogs), Calculator],
            ["سود ناخالص", formatCompactRial(data?.kpis.grossProfit), TrendingUp],
            ["حقوق، بیمه و مزایا", formatCompactRial(data?.kpis.payroll), Users],
            ["کل هزینه شامل بهای تمام‌شده", formatCompactRial(data?.kpis.totalCost), Banknote],
            ["سود خالص", formatCompactRial(data?.kpis.netProfit), CircleDollarSign],
            ["حاشیه سود خالص", formatPercent(data?.kpis.netMarginPct), Percent],
          ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, lg: 3 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
        </Grid>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="روند فروش، سود ناخالص و سود خالص" height={380} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "فروش خالص", data: data?.monthly.map((r) => r.netSales) ?? [], type: "bar", color: "#62D8D0" }, { name: "سود ناخالص", data: data?.monthly.map((r) => r.grossProfit) ?? [], color: "#006060" }, { name: "سود خالص", data: data?.monthly.map((r) => r.netProfit) ?? [], color: "#48B978" }]} valueFormatter={formatCompactRial} /></ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="تفکیک هزینه‌های ماه منتخب" height={380} loading={loading}><GenericDonut labels={data?.expenseBreakdown.map((r) => r.item) ?? []} values={data?.expenseBreakdown.map((r) => r.amount) ?? []} /></ChartCard></Grid>
        </Grid>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="نسبت حقوق و هزینه به فروش" height={330} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "حقوق به فروش", data: data?.monthly.map((r) => r.netSales ? r.payroll / r.netSales * 100 : 0) ?? [], color: "#006060" }, { name: "هزینه به فروش", data: data?.monthly.map((r) => r.netSales ? r.expenses / r.netSales * 100 : 0) ?? [], color: "#E0645A" }]} valueFormatter={formatPercent} /></ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="فروش و حاشیه سود مراکز" height={330} loading={loading}><InsightScatterChart points={(data?.byCenter ?? []).map((r) => ({ name: r.name, sales: r.netSales, marginPct: r.netMarginPct, profit: r.netProfit }))} /></ChartCard></Grid>
        </Grid>
      </> : <>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="سود خالص به تفکیک مرکز فروش" height={370} loading={loading}><SimpleBarChart labels={(data?.byCenter ?? []).reverse().map((r) => r.name)} values={(data?.byCenter ?? []).reverse().map((r) => r.netProfit)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="فروش و حاشیه سود کارکنان فروش" height={370} loading={loading}><InsightScatterChart points={(data?.byPerson ?? []).map((r) => ({ name: r.name, sales: r.netSales, marginPct: r.netMarginPct, profit: r.netProfit }))} /></ChartCard></Grid>
        </Grid>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="محصولات پرسود" height={380} loading={loading}><SimpleBarChart labels={(data?.byProductTop ?? []).slice(0, 12).reverse().map((r) => r.name)} values={(data?.byProductTop ?? []).slice(0, 12).reverse().map((r) => r.netProfit)} valueFormatter={formatCompactRial} color="#48B978" /></ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="محصولات زیان‌ده" height={380} loading={loading}><SimpleBarChart labels={(data?.byProductBottom ?? []).slice(0, 12).reverse().map((r) => r.name)} values={(data?.byProductBottom ?? []).slice(0, 12).reverse().map((r) => r.netProfit)} valueFormatter={formatCompactRial} color="#E0645A" /></ChartCard></Grid>
        </Grid>
        <ChartCard title="مشتریان با بیشترین اثر بر سود" height={500} loading={loading}><InsightDataTable rows={data?.byCustomer ?? []} columns={[
          { key: "name", label: "مشتری" }, { key: "netSales", label: "فروش خالص", render: (r) => formatCompactRial(r.netSales) },
          { key: "grossProfit", label: "سود ناخالص", render: (r) => formatCompactRial(r.grossProfit) },
          { key: "netProfit", label: "سود خالص", render: (r) => formatCompactRial(r.netProfit) },
          { key: "netMarginPct", label: "حاشیه سود", render: (r) => formatPercent(r.netMarginPct) },
        ]} maxHeight={440} /></ChartCard>
      </>}
    </Box>
  );
}
