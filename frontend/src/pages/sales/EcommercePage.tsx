import { useEffect, useMemo, useState } from "react";
import { Box, Grid } from "@mui/material";
import { Boxes, PackageCheck, ReceiptText, Repeat2, ShoppingCart, TrendingUp, Users, Wallet } from "lucide-react";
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

interface EcommerceResponse {
  source: string; coverage: { minDate: string; maxDate: string };
  filters: { employees: string[]; groups: string[] };
  kpis: { netSales: number; quantity: number; invoices: number; customers: number; averageOrderValue: number; averageItemsPerOrder: number; repeatPurchaseRatePct: number; latestSalesGrowthPct: number | null; multiProductOrderRatePct: number };
  trend: { year: number; month: number; netSales: number; quantity: number; invoices: number; customers: number }[];
  acquisition: { year: number; month: number; newCustomers: number; returningCustomers: number }[];
  byGroup: { name: string; netSales: number; quantity: number }[];
  topProducts: { name: string; netSales: number; quantity: number; invoices: number }[];
  byEmployee: { name: string; netSales: number; quantity: number; invoices: number }[];
  topCustomers: { customerName: string; invoices: number; netSales: number }[];
  basketBands: { label: string; orders: number }[];
}

export default function EcommercePage() {
  const { years, months } = useGlobalFilters();
  const [employees, setEmployees] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<EcommerceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.ecommerce<EcommerceResponse>({ years, months, employees, groups }).then(setData).finally(() => setLoading(false));
  }, [years, months, employees, groups]);
  const labels = useMemo(() => data?.trend.map((r) => `${PERSIAN_MONTHS[r.month - 1]?.label} ${r.year}`) ?? [], [data]);
  return (
    <Box>
      <InsightModuleHeader title="ایکامرس" description="فروش آنلاین، رفتار سفارش و ترکیب مشتری جدید و بازگشتی" source={data?.source ?? "گزارش کل فروش یکپارچه.xlsx"} coverage={data?.coverage} />
      <InsightFilters filters={[
        { label: "کارمند فروش", options: data?.filters.employees ?? [], value: employees, onChange: setEmployees },
        { label: "گروه کالا", options: data?.filters.groups ?? [], value: groups, onChange: setGroups },
      ]} />
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["فروش آنلاین", formatCompactRial(data?.kpis.netSales), Wallet],
          ["تعداد سفارش", formatInt(data?.kpis.invoices), ShoppingCart],
          ["مشتریان", formatInt(data?.kpis.customers), Users],
          ["میانگین ارزش سفارش", formatCompactRial(data?.kpis.averageOrderValue), ReceiptText],
          ["میانگین قلم سفارش", formatInt(data?.kpis.averageItemsPerOrder), Boxes],
          ["نرخ تکرار خرید", formatPercent(data?.kpis.repeatPurchaseRatePct), Repeat2],
          ["سفارش چندمحصولی", formatPercent(data?.kpis.multiProductOrderRatePct), PackageCheck],
          ["رشد فروش اخیر", formatPercent(data?.kpis.latestSalesGrowthPct), TrendingUp],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 1.5 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 8 }}><ChartCard title="روند فروش و سفارش آنلاین" height={360} loading={loading}><InsightMultiSeriesChart labels={labels} series={[{ name: "فروش آنلاین", data: data?.trend.map((r) => r.netSales) ?? [], type: "bar", color: "#006060" }, { name: "تعداد سفارش", data: data?.trend.map((r) => r.invoices) ?? [], color: "#D4A24C", yAxisIndex: 1 }]} valueFormatter={formatCompactRial} secondaryFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 4 }}><ChartCard title="اندازه سفارش آنلاین" height={360} loading={loading}><GenericDonut labels={data?.basketBands.map((r) => r.label) ?? []} values={data?.basketBands.map((r) => r.orders) ?? []} valueFormatter={formatInt} /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="مشتری جدید و بازگشتی" height={350} loading={loading}><InsightMultiSeriesChart labels={data?.acquisition.map((r) => `${PERSIAN_MONTHS[r.month - 1]?.label} ${r.year}`) ?? []} series={[{ name: "مشتری جدید", data: data?.acquisition.map((r) => r.newCustomers) ?? [], type: "bar", color: "#85C68F" }, { name: "مشتری بازگشتی", data: data?.acquisition.map((r) => r.returningCustomers) ?? [], type: "bar", color: "#006060" }]} valueFormatter={formatInt} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="ترکیب گروه‌های کالایی آنلاین" height={350} loading={loading}><GenericDonut labels={data?.byGroup.map((r) => r.name) ?? []} values={data?.byGroup.map((r) => r.netSales) ?? []} /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="محصولات برتر آنلاین" height={390} loading={loading}><SimpleBarChart labels={(data?.topProducts ?? []).slice(0, 12).reverse().map((r) => r.name)} values={(data?.topProducts ?? []).slice(0, 12).reverse().map((r) => r.netSales)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="سهم کارکنان کانال آنلاین" height={390} loading={loading}><SimpleBarChart labels={(data?.byEmployee ?? []).reverse().map((r) => r.name)} values={(data?.byEmployee ?? []).reverse().map((r) => r.netSales)} valueFormatter={formatCompactRial} color="#D4A24C" /></ChartCard></Grid>
      </Grid>
      <ChartCard title="مشتریان باارزش ایکامرس" height={430} loading={loading}><InsightDataTable rows={data?.topCustomers ?? []} columns={[
        { key: "customerName", label: "مشتری" }, { key: "invoices", label: "تعداد سفارش", render: (r) => formatInt(r.invoices) },
        { key: "netSales", label: "ارزش خرید", render: (r) => formatCompactRial(r.netSales) },
      ]} maxHeight={370} /></ChartCard>
    </Box>
  );
}
