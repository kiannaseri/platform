import { useEffect, useMemo, useState } from "react";
import { Box, Grid } from "@mui/material";
import { Boxes, PackageSearch, ReceiptText, ShoppingBasket, Split, Wallet } from "lucide-react";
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
import InsightDataTable from "../../components/insights/InsightDataTable";

interface BasketResponse {
  source: string;
  filters: { centers: string[]; employees: string[]; groups: string[] };
  kpis: { invoices: number; totalSales: number; totalItems: number; averageOrderValue: number; averageItemsPerInvoice: number; multiProductBasketRatePct: number; crossGroupBasketRatePct: number };
  monthly: { year: number; month: number; averageOrderValue: number; averageItemsPerInvoice: number }[];
  basketBands: { label: string; invoices: number }[];
  groupMix: { name: string; quantity: number; netSales: number }[];
  topProducts: { name: string; quantity: number; netSales: number; invoices: number }[];
  productPairs: { firstProduct: string; secondProduct: string; invoices: number; supportPct: number }[];
  groupPairs: { firstGroup: string; secondGroup: string; invoices: number }[];
}

export default function BasketAnalysisPage() {
  const { years, months } = useGlobalFilters();
  const [centers, setCenters] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<BasketResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.basket<BasketResponse>({ years, months, centers, employees, groups }).then(setData).finally(() => setLoading(false));
  }, [years, months, centers, employees, groups]);
  const labels = useMemo(() => data?.monthly.map((row) => `${PERSIAN_MONTHS[row.month - 1]?.label} ${row.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="تحلیل سبد خرید" description="اندازه سبد، تنوع کالا و فرصت‌های فروش مکمل" source={data?.source ?? "گزارش کل فروش یکپارچه.xlsx"} />
      <InsightFilters filters={[
        { label: "مرکز فروش", options: data?.filters.centers ?? [], value: centers, onChange: setCenters },
        { label: "کارمند فروش", options: data?.filters.employees ?? [], value: employees, onChange: setEmployees },
        { label: "گروه کالا", options: data?.filters.groups ?? [], value: groups, onChange: setGroups },
      ]} />
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["تعداد سبد", formatInt(data?.kpis.invoices), ReceiptText],
          ["فروش سبدها", formatCompactRial(data?.kpis.totalSales), Wallet],
          ["میانگین ارزش سبد", formatCompactRial(data?.kpis.averageOrderValue), ShoppingBasket],
          ["میانگین تعداد قلم", formatInt(data?.kpis.averageItemsPerInvoice), Boxes],
          ["سبد چندمحصولی", formatPercent(data?.kpis.multiProductBasketRatePct), PackageSearch],
          ["فروش بین‌گروهی", formatPercent(data?.kpis.crossGroupBasketRatePct), Split],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 2 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="روند ارزش و اندازه سبد" height={340} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "میانگین ارزش سبد", data: data?.monthly.map((r) => r.averageOrderValue) ?? [], type: "bar", color: "#006060" }, { name: "میانگین تعداد قلم", data: data?.monthly.map((r) => r.averageItemsPerInvoice) ?? [], color: "#D4A24C", yAxisIndex: 1 }]} valueFormatter={formatCompactRial} secondaryFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="توزیع اندازه سبد" height={340} loading={loading}><GenericDonut labels={data?.basketBands.map((r) => r.label) ?? []} values={data?.basketBands.map((r) => r.invoices) ?? []} valueFormatter={formatInt} /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="ترکیب گروه‌های کالایی" height={380} loading={loading}><GenericDonut labels={data?.groupMix.map((r) => r.name) ?? []} values={data?.groupMix.map((r) => r.netSales) ?? []} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="محصولات محرک سبد" height={380} loading={loading}><SimpleBarChart labels={(data?.topProducts ?? []).slice(0, 12).reverse().map((r) => r.name)} values={(data?.topProducts ?? []).slice(0, 12).reverse().map((r) => r.netSales)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="محصولاتی که بیشتر با هم خریداری می‌شوند" height={430} loading={loading}><InsightDataTable rows={data?.productPairs ?? []} columns={[
          { key: "firstProduct", label: "محصول اول" }, { key: "secondProduct", label: "محصول مکمل" },
          { key: "invoices", label: "سبد مشترک", render: (r) => formatInt(r.invoices) },
          { key: "supportPct", label: "سهم از سبدها", render: (r) => formatPercent(r.supportPct) },
        ]} maxHeight={370} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="قوی‌ترین پیوند گروه‌های کالا" height={430} loading={loading}><SimpleBarChart labels={(data?.groupPairs ?? []).slice(0, 10).reverse().map((r) => `${r.firstGroup} + ${r.secondGroup}`)} values={(data?.groupPairs ?? []).slice(0, 10).reverse().map((r) => r.invoices)} valueFormatter={formatInt} color="#D4A24C" /></ChartCard></Grid>
      </Grid>
    </Box>
  );
}
