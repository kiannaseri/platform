import { useEffect, useMemo, useState } from "react";
import { Box, Grid } from "@mui/material";
import { BadgeDollarSign, Coins, Crown, ReceiptText, Repeat2, Store, UserRoundCheck, Users } from "lucide-react";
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

interface CustomerClubResponse {
  source: string; coverage: { minDate: string; maxDate: string };
  filters: { centers: string[]; employees: string[] };
  kpis: { totalSales: number; customers: number; invoices: number; averageOrderValue: number; repeatPurchaseRatePct: number; retentionRatePct: number; churnRatePct: number; oneTimeCustomerRatePct: number; goldenSharePct: number; creditBalance: number; pointsBalance: number; multiStoreCustomers: number; averageRelationshipDays: number };
  tiers: { tier: string; customers: number; averageSpend: number; averageRelationshipDays: number }[];
  monthly: { year: number; month: number; netSales: number; customers: number }[];
  byStore: { center: string; netSales: number; customers: number }[];
  topProducts: { name: string; quantity: number; netSales: number }[];
  lrfmSegments: { segment: string; customers: number; monetaryValue: number }[];
  relationshipGroups: { label: string; customers: number }[];
  rankingFunnel: { total: number; bronzeOrHigher: number; silverOrHigher: number; golden: number };
  engagementFunnel: { total: number; twoInvoices: number; fiveInvoices: number; golden: number };
  customers: ClubCustomer[];
}
interface ClubCustomer { customerName: string; center: string; frequency: number; monetaryValue: number; recencyDays: number; relationshipLengthDays: number; pointsBalance: number; creditBalance: number; tier: string; lrfm: { segment: string; total: number } }

export default function CustomerClubPage() {
  const { years, months } = useGlobalFilters();
  const [centers, setCenters] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [data, setData] = useState<CustomerClubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.club<CustomerClubResponse>({ years, months, centers, employees }).then(setData).finally(() => setLoading(false));
  }, [years, months, centers, employees]);
  const labels = useMemo(() => data?.monthly.map((r) => `${PERSIAN_MONTHS[r.month - 1]?.label} ${r.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="باشگاه مشتریان" description="وفاداری، امتیازها، اعتبار و تحلیل LRFM مشتریان" source={data?.source ?? "گزارش باشگاه مشتریان.xlsx"} coverage={data?.coverage} />
      <InsightFilters filters={[
        { label: "فروشگاه", options: data?.filters.centers ?? [], value: centers, onChange: setCenters },
        { label: "صندوق‌دار", options: data?.filters.employees ?? [], value: employees, onChange: setEmployees },
      ]} />
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["فروش باشگاه", formatCompactRial(data?.kpis.totalSales), BadgeDollarSign],
          ["اعضای باشگاه", formatInt(data?.kpis.customers), Users],
          ["میانگین ارزش فاکتور", formatCompactRial(data?.kpis.averageOrderValue), ReceiptText],
          ["نرخ تکرار خرید", formatPercent(data?.kpis.repeatPurchaseRatePct), Repeat2],
          ["نرخ نگهداشت", formatPercent(data?.kpis.retentionRatePct), UserRoundCheck],
          ["سهم Golden Tea", formatPercent(data?.kpis.goldenSharePct), Crown],
          ["مانده اعتبار", formatCompactRial(data?.kpis.creditBalance), Coins],
          ["مشتری چندفروشگاهی", formatInt(data?.kpis.multiStoreCustomers), Store],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 1.5 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="رده‌های وفاداری" height={350} loading={loading}><GenericDonut labels={data?.tiers.map((r) => r.tier) ?? []} values={data?.tiers.map((r) => r.customers) ?? []} colors={["#A6845B", "#9CA3AF", "#D4AF37"]} valueFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="روند فروش و مشتریان فعال باشگاه" height={350} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "فروش خالص", data: data?.monthly.map((r) => r.netSales) ?? [], type: "bar", color: "#006060" }, { name: "مشتریان فعال", data: data?.monthly.map((r) => r.customers) ?? [], color: "#D4AF37", yAxisIndex: 1 }]} valueFormatter={formatCompactRial} secondaryFormatter={formatInt} /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="بخش‌بندی LRFM" height={360} loading={loading}><GenericDonut labels={data?.lrfmSegments.map((r) => r.segment) ?? []} values={data?.lrfmSegments.map((r) => r.customers) ?? []} valueFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="فروش به تفکیک فروشگاه" height={360} loading={loading}><SimpleBarChart labels={(data?.byStore ?? []).reverse().map((r) => r.center)} values={(data?.byStore ?? []).reverse().map((r) => r.netSales)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="محصولات محبوب اعضا" height={360} loading={loading}><SimpleBarChart labels={(data?.topProducts ?? []).slice(0, 10).reverse().map((r) => r.name)} values={(data?.topProducts ?? []).slice(0, 10).reverse().map((r) => r.quantity)} valueFormatter={formatInt} color="#D4A24C" /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="طول رابطه مشتری" height={320} loading={loading}><GenericDonut labels={data?.relationshipGroups.map((r) => r.label) ?? []} values={data?.relationshipGroups.map((r) => r.customers) ?? []} valueFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="قیف ارتقای رده وفاداری" height={320} loading={loading}><SimpleBarChart labels={["Golden Tea", "Silver به بالا", "Bronze به بالا", "کل مشتریان"]} values={data ? [data.rankingFunnel.golden, data.rankingFunnel.silverOrHigher, data.rankingFunnel.bronzeOrHigher, data.rankingFunnel.total] : []} valueFormatter={formatInt} color="#D4AF37" /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="قیف تعامل مشتری" height={320} loading={loading}><SimpleBarChart labels={["Golden Tea", "۵ فاکتور یا بیشتر", "۲ فاکتور یا بیشتر", "کل مشتریان"]} values={data ? [data.engagementFunnel.golden, data.engagementFunnel.fiveInvoices, data.engagementFunnel.twoInvoices, data.engagementFunnel.total] : []} valueFormatter={formatInt} color="#006060" /></ChartCard></Grid>
      </Grid>
      <ChartCard title="پروفایل مشتریان برتر و امتیاز LRFM" height={520} loading={loading}>
        <InsightDataTable rows={data?.customers ?? []} columns={[
          { key: "customerName", label: "مشتری" }, { key: "center", label: "فروشگاه" },
          { key: "tier", label: "رده", render: (r) => <StatusChip label={r.tier} /> },
          { key: "lrfm", label: "بخش LRFM", render: (r) => r.lrfm.segment },
          { key: "frequency", label: "تکرار", render: (r) => formatInt(r.frequency) },
          { key: "recencyDays", label: "آخرین خرید", render: (r) => `${formatInt(r.recencyDays)} روز` },
          { key: "monetaryValue", label: "ارزش مشتری", render: (r) => formatCompactRial(r.monetaryValue) },
          { key: "pointsBalance", label: "مانده امتیاز", render: (r) => formatInt(r.pointsBalance) },
        ]} maxHeight={455} />
      </ChartCard>
    </Box>
  );
}
