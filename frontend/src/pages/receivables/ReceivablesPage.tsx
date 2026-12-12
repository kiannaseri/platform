import { useEffect, useState } from "react";
import { Alert, Box, Grid } from "@mui/material";
import { AlertTriangle, Clock3, Landmark, PieChart, ShieldAlert, Users, Wallet, WalletCards } from "lucide-react";
import { useGlobalFilters } from "../../app/store/filtersStore";
import { tshopInsightsApi } from "../../lib/api/tshopInsightsApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import KpiCard from "../../components/common/KpiCard";
import ChartCard from "../../components/charts/ChartCard";
import GenericDonut from "../../components/charts/GenericDonut";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightDataTable from "../../components/insights/InsightDataTable";

interface ReceivablesResponse {
  source: string; coverage: { minDate: string; maxDate: string };
  filters: { visitors: string[] };
  kpis: { totalUnpaid: number; collectionRatePct: number; debtorCustomers: number; weightedDebtAgeDays: number; overdueAmount: number; overdueSharePct: number; highRiskCustomers: number; topFiveConcentrationPct: number };
  ageBuckets: { bucket: string; unpaid: number; invoices: number }[];
  byVisitor: Breakdown[]; byCustomerGroup: Breakdown[]; bySettlement: Breakdown[];
  topCustomers: Customer[]; actionList: Customer[];
}
interface Breakdown { name: string; unpaid: number; invoices: number }
interface Customer { customerCode: string; customerName: string; unpaid: number; maxDebtAgeDays: number; maxDelayDays: number; invoices: number; visitor: string; riskScore?: number }

export default function ReceivablesPage() {
  const { years, months } = useGlobalFilters();
  const [visitors, setVisitors] = useState<string[]>([]);
  const [data, setData] = useState<ReceivablesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    tshopInsightsApi.receivables<ReceivablesResponse>({ years, months, employees: visitors }).then(setData).finally(() => setLoading(false));
  }, [years, months, visitors]);
  return (
    <Box>
      <InsightModuleHeader title="مانده مطالبات" description="ریسک وصول، سن بدهی و اولویت پیگیری مشتریان" source={data?.source ?? "مانده مطالبات مهرثمین.xlsx"} coverage={data?.coverage} />
      <InsightFilters filters={[{ label: "ویزیتور", options: data?.filters.visitors ?? [], value: visitors, onChange: setVisitors }]} />
      <Alert severity="warning" sx={{ mb: 2 }}>فایل مطالبات ستون مرکز فروش ندارد؛ گزارش عمداً بر اساس ویزیتور، گروه مشتری، روش تسویه و سن بدهی نمایش داده می‌شود تا تفکیک ساختگی ایجاد نشود.</Alert>
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {[
          ["مانده پرداخت‌نشده", formatCompactRial(data?.kpis.totalUnpaid), Wallet],
          ["نرخ وصول", formatPercent(data?.kpis.collectionRatePct), PieChart],
          ["مشتریان بدهکار", formatInt(data?.kpis.debtorCustomers), Users],
          ["سن وزنی بدهی", `${formatInt(data?.kpis.weightedDebtAgeDays)} روز`, Clock3],
          ["مانده سررسیدگذشته", formatCompactRial(data?.kpis.overdueAmount), AlertTriangle],
          ["سهم سررسیدگذشته", formatPercent(data?.kpis.overdueSharePct), ShieldAlert],
          ["مشتری پرریسک", formatInt(data?.kpis.highRiskCustomers), Landmark],
          ["تمرکز ۵ بدهکار اول", formatPercent(data?.kpis.topFiveConcentrationPct), WalletCards],
        ].map(([title, value, icon]) => <Grid key={String(title)} size={{ xs: 12, sm: 6, md: 4, lg: 1.5 }}><KpiCard title={String(title)} value={String(value)} icon={icon as any} loading={loading} /></Grid>)}
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="نردبان سن مطالبات" height={360} loading={loading}><GenericDonut labels={data?.ageBuckets.map((r) => r.bucket) ?? []} values={data?.ageBuckets.map((r) => r.unpaid) ?? []} colors={["#48B978", "#85C68F", "#D4A24C", "#E58A62", "#E0645A"]} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="مانده به تفکیک ویزیتور" height={360} loading={loading}><SimpleBarChart labels={(data?.byVisitor ?? []).slice(0, 12).reverse().map((r) => r.name)} values={(data?.byVisitor ?? []).slice(0, 12).reverse().map((r) => r.unpaid)} valueFormatter={formatCompactRial} color="#006060" /></ChartCard></Grid>
      </Grid>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="مطالبات بر اساس روش تسویه" height={340} loading={loading}><GenericDonut labels={data?.bySettlement.map((r) => r.name) ?? []} values={data?.bySettlement.map((r) => r.unpaid) ?? []} /></ChartCard></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="مطالبات بر اساس گروه مشتری" height={340} loading={loading}><GenericDonut labels={data?.byCustomerGroup.map((r) => r.name) ?? []} values={data?.byCustomerGroup.map((r) => r.unpaid) ?? []} /></ChartCard></Grid>
      </Grid>
      <ChartCard title="صف پیگیری وصول؛ مرتب‌شده بر اساس مبلغ و سن بدهی" height={480} loading={loading}>
        <InsightDataTable rows={data?.actionList ?? []} columns={[
          { key: "customerName", label: "مشتری" }, { key: "visitor", label: "ویزیتور" },
          { key: "unpaid", label: "مانده", render: (r) => formatCompactRial(r.unpaid) },
          { key: "maxDebtAgeDays", label: "سن بدهی", render: (r) => `${formatInt(r.maxDebtAgeDays)} روز` },
          { key: "maxDelayDays", label: "تأخیر وصول", render: (r) => `${formatInt(r.maxDelayDays)} روز` },
          { key: "invoices", label: "تعداد فاکتور", render: (r) => formatInt(r.invoices) },
        ]} maxHeight={420} />
      </ChartCard>
    </Box>
  );
}
