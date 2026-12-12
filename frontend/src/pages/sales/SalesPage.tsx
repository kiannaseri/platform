import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, Grid, Paper, Typography } from "@mui/material";
import { BadgeDollarSign, Boxes, ReceiptText, ShoppingBag, Store, Users } from "lucide-react";
import { useGlobalFilters } from "../../app/store/filtersStore";
import { salesApi, type TshopSalesDashboard, type TshopSalesMetric } from "../../lib/api/salesApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import KpiCard from "../../components/common/KpiCard";
import ChartCard from "../../components/charts/ChartCard";
import GenericDonut from "../../components/charts/GenericDonut";
import MetricHorizontalBarChart from "../../components/management/MetricHorizontalBarChart";
import SalesFiltersBar from "../../components/sales/SalesFiltersBar";
import SalesMultiYearTrendChart from "../../components/sales/SalesMultiYearTrendChart";
import SalesDailyAreaChart from "../../components/sales/SalesDailyAreaChart";
import SalesDecompositionTree from "../../components/sales/SalesDecompositionTree";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

export default function SalesPage() {
  const years = useGlobalFilters((state) => state.years);
  const months = useGlobalFilters((state) => state.months);
  const [metric, setMetric] = useState<TshopSalesMetric>("quantity");
  const [centers, setCenters] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<TshopSalesDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filters = useMemo(() => ({
    years: years.map(Number),
    months: months.map(Number),
    centers,
    employees,
    groups,
  }), [years, months, centers, employees, groups]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    salesApi.tshopDashboard(filters)
      .then((response) => { if (active) setData(response); })
      .catch(() => { if (active) setError("داده‌های فروش بارگذاری نشد. دیتابیس فروش TShop را به‌روزرسانی کنید."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters]);

  const formatter = metric === "rial" ? formatCompactRial : formatInt;
  const metricValue = (row: { amount: number; qty: number } | null | undefined) => row ? (metric === "rial" ? row.amount : row.qty) : 0;
  const total = metric === "rial" ? data?.kpis.amount ?? 0 : data?.kpis.qty ?? 0;
  const growth = metric === "rial" ? data?.kpis.latestAmountGrowthPct : data?.kpis.latestQtyGrowthPct;
  const trendValues = (data?.trend ?? []).map((row) => metric === "rial" ? row.amount : row.qty);
  const centerValues = (data?.centers ?? []).map(metricValue);
  const employeeValues = (data?.employees ?? []).map(metricValue);
  const productValues = (data?.products ?? []).slice(0, 35).map(metricValue);
  const customerValues = (data?.customers ?? []).map(metricValue);

  return (
    <Box sx={{ pb: 5 }}>
      <Paper elevation={0} sx={{ p: { xs: 2.5, md: 3.25 }, mb: 2.5, borderRadius: 1, background: "rgba(0,96,96,.16)", borderColor: "rgba(75,201,192,.28)" }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 2, flexWrap: "wrap" }}>
          <Box>
            <Typography variant="h4" fontWeight={900}>تحلیل فروش</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              روند، ترکیب و عوامل محرک فروش TShop با امکان جابه‌جایی هماهنگ بین نمای تعدادی و ریالی
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Chip size="small" label={data?.period ? `آخرین دوره: ${MONTHS[data.period.month - 1]} ${data.period.year}` : "بدون دوره"} />
            <Chip size="small" color="success" variant="outlined" label="منبع: گزارش کل فروش یکپارچه" />
          </Box>
        </Box>
      </Paper>

      <SalesFiltersBar
        options={data?.filters ?? null}
        centers={centers}
        employees={employees}
        groups={groups}
        metric={metric}
        onCentersChange={setCenters}
        onEmployeesChange={setEmployees}
        onGroupsChange={setGroups}
        onMetricChange={setMetric}
      />

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title={metric === "rial" ? "فروش کل ریالی" : "فروش کل تعدادی"} value={formatter(total)} trendPct={growth} subtitle="رشد آخرین دوره" icon={metric === "rial" ? BadgeDollarSign : ShoppingBag} sparkline={trendValues} loading={loading} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title="تعداد فاکتور" value={formatInt(data?.kpis.invoices)} icon={ReceiptText} loading={loading} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title={metric === "rial" ? "میانگین مبلغ هر فاکتور" : "میانگین تعداد هر فاکتور"} value={metric === "rial" ? formatCompactRial(data?.kpis.averageInvoiceAmount) : formatInt(data?.kpis.averageInvoiceQty)} icon={Boxes} loading={loading} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title="مشتریان دارای خرید" value={formatInt(data?.kpis.customers)} icon={Users} loading={loading} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title="مرکز فروش اول" value={data?.kpis.topCenter?.name ?? "—"} subtitle={formatter(metricValue(data?.kpis.topCenter))} icon={Store} loading={loading} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 2 }}><KpiCard title="سهم ۵ مشتری اول" value={formatPercent(data?.kpis.topFiveCustomerSharePct)} subtitle="از فروش ریالی انتخاب‌شده" icon={Users} loading={loading} /></Grid>
      </Grid>

      <ChartCard title={`روند فروش ${metric === "rial" ? "ریالی" : "تعدادی"} ماهانه به تفکیک سال`} height={390} loading={loading} empty={!data?.trend.length}>
        <SalesMultiYearTrendChart rows={data?.trend ?? []} metric={metric} />
      </ChartCard>

      <Box sx={{ mt: 2 }}>
        <ChartCard title={`درخت تحلیل روند فروش ${metric === "rial" ? "ریالی" : "تعدادی"}`} height={610} loading={loading} empty={!data} maximizable>
          <SalesDecompositionTree filters={filters} metric={metric} total={total} />
        </ChartCard>
      </Box>

      <Grid container spacing={2} sx={{ mt: 0 }}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <ChartCard title={`روند روزانه ${data?.period ? `${MONTHS[data.period.month - 1]} ${data.period.year}` : "آخرین ماه"}`} height={350} loading={loading} empty={!data?.daily.length}>
            <SalesDailyAreaChart rows={data?.daily ?? []} metric={metric} />
          </ChartCard>
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          <ChartCard title={`مشتریان برتر از نظر فروش ${metric === "rial" ? "ریالی" : "تعدادی"}`} height={350} loading={loading} empty={!data?.customers.length}>
            <MetricHorizontalBarChart labels={(data?.customers ?? []).map((row) => row.name)} values={customerValues} formatter={formatter} />
          </ChartCard>
        </Grid>
      </Grid>

      <Grid container spacing={2} sx={{ mt: 0 }}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard title={`فروش ${metric === "rial" ? "ریالی" : "تعدادی"} مراکز فروش`} height={420} loading={loading} empty={!data?.centers.length}>
            <MetricHorizontalBarChart labels={(data?.centers ?? []).map((row) => row.name)} values={centerValues} formatter={formatter} />
          </ChartCard>
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard title={`فروش ${metric === "rial" ? "ریالی" : "تعدادی"} کارکنان فروش`} height={420} loading={loading} empty={!data?.employees.length}>
            <MetricHorizontalBarChart labels={(data?.employees ?? []).map((row) => row.name)} values={employeeValues} formatter={formatter} />
          </ChartCard>
        </Grid>
      </Grid>

      <Grid container spacing={2} sx={{ mt: 0 }}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard title={`سهم هر مرکز فروش از فروش ${metric === "rial" ? "ریالی" : "تعدادی"}`} height={380} loading={loading} empty={!data?.centers.length}>
            <GenericDonut labels={(data?.centers ?? []).map((row) => row.name)} values={centerValues} valueFormatter={formatter} />
          </ChartCard>
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <ChartCard title={`ترکیب فروش ${metric === "rial" ? "ریالی" : "تعدادی"} گروه‌های کالایی`} height={380} loading={loading} empty={!data?.productGroups.length}>
            <GenericDonut labels={(data?.productGroups ?? []).map((row) => row.name)} values={(data?.productGroups ?? []).map(metricValue)} valueFormatter={formatter} />
          </ChartCard>
        </Grid>
      </Grid>

      <Box sx={{ mt: 2 }}>
        <ChartCard title={`محصولات برتر بر اساس فروش ${metric === "rial" ? "ریالی" : "تعدادی"}`} height={620} loading={loading} empty={!data?.products.length}>
          <MetricHorizontalBarChart labels={(data?.products ?? []).slice(0, 35).map((row) => row.name)} values={productValues} formatter={formatter} />
        </ChartCard>
      </Box>
    </Box>
  );
}
