import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Grid, LinearProgress, Paper, Typography } from "@mui/material";
import { Building2, CircleOff, ReceiptText, RotateCcw, TrendingUp, Users } from "lucide-react";
import { useGlobalFilters, PERSIAN_MONTHS } from "../../app/store/filtersStore";
import { tshopInsightsApi } from "../../lib/api/tshopInsightsApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import KpiCard from "../../components/common/KpiCard";
import ChartCard from "../../components/charts/ChartCard";
import GenericDonut from "../../components/charts/GenericDonut";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightMultiSeriesChart from "../../components/insights/InsightMultiSeriesChart";
import InsightDataTable, { StatusChip } from "../../components/insights/InsightDataTable";
import HorecaAcquisitionPanel from "./HorecaAcquisitionPanel";

interface HorecaResponse {
  source: string;
  coverage: { minDate: string; maxDate: string };
  filters: { employees: string[]; groups: string[] };
  kpis: { customers: number; activeCustomers: number; inactiveCustomers: number; endedCustomers: number; netSales: number; invoices: number; averageOrderValue: number; repeatPurchaseRatePct: number };
  statuses: { status: string; customers: number; netSales: number }[];
  trend: { year: number; month: number; netSales: number; customers: number }[];
  topCustomers: CustomerRow[];
  actionList: CustomerRow[];
}
interface CustomerRow { customerCode: string; customerName: string; lastPurchase: string; invoices: number; netSales: number; daysSinceLastPurchase: number; status: string }

export default function HorecaCustomersPage() {
  const { years, months } = useGlobalFilters();
  const [employees, setEmployees] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<HorecaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.horeca<HorecaResponse>({ years, months, employees, groups }).then(setData).finally(() => setLoading(false));
  }, [years, months, employees, groups]);

  const activePct = data?.kpis.customers ? data.kpis.activeCustomers / data.kpis.customers * 100 : 0;
  const labels = useMemo(() => data?.trend.map((row) => `${PERSIAN_MONTHS[row.month - 1]?.label ?? row.month} ${row.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="وضعیت مشتریان هورکا" description="رصد فعالیت، بازگشت و فهرست اقدام مشتریان کانال هورکا" source={data?.source ?? "گزارش کل فروش یکپارچه.xlsx"} coverage={data?.coverage} />
      <InsightFilters filters={[
        { label: "ویزیتور", options: data?.filters.employees ?? [], value: employees, onChange: setEmployees },
        { label: "گروه کالا", options: data?.filters.groups ?? [], value: groups, onChange: setGroups },
      ]} />
      <Alert severity="info" sx={{ mb: 2 }}>وضعیت «پایان کار» بر اساس فهرست تأییدشده شما تعیین می‌شود. سایر مشتریان با بیش از ۶۰ روز فاصله از آخرین خرید «غیرفعال» هستند.</Alert>
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["کل مشتریان هورکا", formatInt(data?.kpis.customers), Users],
          ["مشتریان فعال", formatInt(data?.kpis.activeCustomers), TrendingUp],
          ["مشتریان غیرفعال", formatInt(data?.kpis.inactiveCustomers), CircleOff],
          ["پایان کار", formatInt(data?.kpis.endedCustomers), Building2],
          ["فروش خالص هورکا", formatCompactRial(data?.kpis.netSales), ReceiptText],
          ["نرخ تکرار خرید", formatPercent(data?.kpis.repeatPurchaseRatePct), RotateCcw],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 2 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Paper elevation={0} sx={{ p: 2, mb: 2, borderInlineStart: "4px solid #48B978" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}><Typography fontWeight={800}>سلامت پرتفوی هورکا</Typography><Typography fontWeight={900}>{formatPercent(activePct)}</Typography></Box>
        <LinearProgress variant="determinate" value={activePct} color={activePct >= 70 ? "success" : "warning"} sx={{ height: 10, borderRadius: 5 }} />
      </Paper>
      <HorecaAcquisitionPanel />
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="روند فروش و مشتریان هورکا" height={340} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "فروش خالص", data: data?.trend.map((r) => r.netSales) ?? [], type: "bar", color: "#006060" }, { name: "تعداد مشتری", data: data?.trend.map((r) => r.customers) ?? [], color: "#D4A24C", yAxisIndex: 1 }]} valueFormatter={formatCompactRial} secondaryFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="ترکیب وضعیت مشتریان" height={340} loading={loading}><GenericDonut labels={data?.statuses.map((r) => r.status) ?? []} values={data?.statuses.map((r) => r.customers) ?? []} colors={["#48B978", "#D4A24C", "#E0645A"]} valueFormatter={formatInt} /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="مشتریان برتر هورکا" height={420} loading={loading}><SimpleBarChart labels={(data?.topCustomers ?? []).slice(0, 10).reverse().map((r) => r.customerName)} values={(data?.topCustomers ?? []).slice(0, 10).reverse().map((r) => r.netSales)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="فهرست اقدام بازگشت مشتری" height={420} loading={loading}>
          <InsightDataTable rows={data?.actionList ?? []} columns={[
            { key: "customerName", label: "مشتری" },
            { key: "status", label: "وضعیت", render: (r) => <StatusChip label={r.status} /> },
            { key: "daysSinceLastPurchase", label: "روز از آخرین خرید", render: (r) => formatInt(r.daysSinceLastPurchase) },
            { key: "netSales", label: "فروش تاریخی", render: (r) => formatCompactRial(r.netSales) },
            { key: "lastPurchase", label: "آخرین خرید" },
          ]} maxHeight={360} />
        </ChartCard></Grid>
      </Grid>
    </Box>
  );
}
