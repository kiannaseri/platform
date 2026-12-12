import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, Grid, LinearProgress, Paper, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { BadgeCheck, Crosshair, Gauge, Medal, Mountain, TrendingUp } from "lucide-react";
import { useGlobalFilters, PERSIAN_MONTHS } from "../../app/store/filtersStore";
import { tshopInsightsApi } from "../../lib/api/tshopInsightsApi";
import { formatInt, formatPercent } from "../../lib/format";
import KpiCard from "../../components/common/KpiCard";
import ChartCard from "../../components/charts/ChartCard";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightMultiSeriesChart from "../../components/insights/InsightMultiSeriesChart";
import InsightDataTable, { StatusChip } from "../../components/insights/InsightDataTable";

const TYPE_LABELS: Record<string, string> = { visitor: "ویزیتور", branch: "فروشگاه", cashier: "صندوق‌دار", ecommerce: "ایکامرس" };
interface TargetBreakdown { name: string; actualQty: number; targetQty: number; overTargetQty: number; attainmentPct: number; status: string }
interface TargetRow { targetType: string; entity: string; productGroup: string; year: number; month: number; targetQty: number; overTargetQty: number; actualQty: number; attainmentPct: number; gapQty: number; status: string }
interface TargetResponse {
  source: string;
  filters: { types: string[]; entities: string[]; groups: string[] };
  kpis: { actualQty: number; targetQty: number; overTargetQty: number; attainmentPct: number; achievedRows: number; overTargetRows: number; remainingQty: number };
  byType: TargetBreakdown[]; byEntity: TargetBreakdown[]; byGroup: TargetBreakdown[];
  monthly: { year: number; month: number; actualQty: number; targetQty: number; attainmentPct: number }[];
  rows: TargetRow[];
}
export default function TargetsPage() {
  const { years, months } = useGlobalFilters();
  const [types, setTypes] = useState<string[]>([]);
  const [entities, setEntities] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<TargetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setLoading(true);
    setError(null);
    tshopInsightsApi.targets<TargetResponse>({ years, months, types, entities, groups })
      .then(setData)
      .catch(() => setError("داده‌های تارگت بارگذاری نشد. وضعیت فایل منبع و سرویس داده را بررسی کنید."))
      .finally(() => setLoading(false));
  }, [years, months, types, entities, groups]);
  const labels = useMemo(() => data?.monthly.map((r) => `${PERSIAN_MONTHS[r.month - 1]?.label} ${r.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="تارگت‌ها" description="تحقق هدف صندوق‌دار، فروشگاه، ویزیتور و ایکامرس بر اساس فروش تعدادی" source={data?.source ?? "گزارش کل فروش یکپارچه.xlsx"} />
      <Button component={Link} to="/sales-scorecards" variant="outlined" sx={{ mb: 2 }}>کارنامه امتیاز فروش</Button>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!loading && !error && data?.rows.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>برای فیلترهای انتخاب‌شده تارگتی ثبت نشده است. فیلتر سال و ماه را پاک کنید.</Alert>
      )}
      <InsightFilters filters={[
        { label: "نوع تارگت", options: data?.filters.types ?? [], value: types, onChange: setTypes },
        { label: "فرد یا مرکز", options: data?.filters.entities ?? [], value: entities, onChange: setEntities },
        { label: "گروه کالا", options: data?.filters.groups ?? [], value: groups, onChange: setGroups },
      ]} />
      <Paper elevation={0} sx={{ p: 2, mb: 2, borderInlineStart: "4px solid #D4A24C" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}><Typography fontWeight={800}>پیشروی کل تارگت</Typography><Typography fontWeight={900}>{formatPercent(data?.kpis.attainmentPct)}</Typography></Box>
        <LinearProgress variant="determinate" value={Math.min(100, data?.kpis.attainmentPct ?? 0)} color={(data?.kpis.attainmentPct ?? 0) >= 100 ? "success" : "warning"} sx={{ height: 12, borderRadius: 6 }} />
      </Paper>
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["فروش واقعی", formatInt(data?.kpis.actualQty), TrendingUp],
          ["تارگت", formatInt(data?.kpis.targetQty), Crosshair],
          ["تحقق کل", formatPercent(data?.kpis.attainmentPct), Gauge],
          ["باقیمانده تا هدف", formatInt(data?.kpis.remainingQty), Mountain],
          ["ردیف‌های محقق‌شده", formatInt(data?.kpis.achievedRows), BadgeCheck],
          ["ردیف‌های بیش‌ازهدف", formatInt(data?.kpis.overTargetRows), Medal],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 2 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="فروش واقعی در برابر تارگت ماهانه" height={350} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "فروش واقعی", data: data?.monthly.map((r) => r.actualQty) ?? [], type: "bar", color: "#006060" }, { name: "تارگت", data: data?.monthly.map((r) => r.targetQty) ?? [], color: "#D4A24C" }]} valueFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="تحقق بر اساس نوع تارگت" height={350} loading={loading}><SimpleBarChart labels={[...(data?.byType ?? [])].reverse().map((r) => TYPE_LABELS[r.name] ?? r.name)} values={[...(data?.byType ?? [])].reverse().map((r) => r.attainmentPct)} valueFormatter={formatPercent} color="#006060" /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="رتبه تحقق فرد یا مرکز" height={450} loading={loading}><SimpleBarChart labels={(data?.byEntity ?? []).slice(0, 14).reverse().map((r) => r.name)} values={(data?.byEntity ?? []).slice(0, 14).reverse().map((r) => r.attainmentPct)} valueFormatter={formatPercent} color="#D4A24C" /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="جزئیات تارگت و شکاف" height={450} loading={loading}><InsightDataTable rows={data?.rows ?? []} columns={[
          { key: "targetType", label: "نوع", render: (r) => TYPE_LABELS[r.targetType] ?? r.targetType },
          { key: "entity", label: "فرد یا مرکز" }, { key: "productGroup", label: "گروه کالا" },
          { key: "actualQty", label: "واقعی", render: (r) => formatInt(r.actualQty) },
          { key: "targetQty", label: "هدف", render: (r) => formatInt(r.targetQty) },
          { key: "attainmentPct", label: "تحقق", render: (r) => formatPercent(r.attainmentPct) },
          { key: "status", label: "وضعیت", render: (r) => <StatusChip label={r.status} /> },
        ]} maxHeight={390} /></ChartCard></Grid>
      </Grid>
    </Box>
  );
}
