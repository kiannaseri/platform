import { useEffect, useState } from "react";
import { Alert, Box, Grid, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { PERSIAN_MONTHS } from "../../app/store/filtersStore";
import { usePageTraceFilters } from "../../app/store/pageTraceStore";
import { salesPerformanceApi, type HorecaAcquisition, type SalesPeriod } from "../../lib/api/salesPerformanceApi";
import { formatInt, formatPercent } from "../../lib/format";
import ChartCard from "../../components/charts/ChartCard";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightMultiSeriesChart from "../../components/insights/InsightMultiSeriesChart";

const key = (p: SalesPeriod) => p.year * 12 + p.month - 1;
const label = (p: SalesPeriod) => `${PERSIAN_MONTHS[p.month - 1]?.label} ${formatInt(p.year).replaceAll("٬", "")}`;
const dayOptions = Array.from({ length: 31 }, (_, index) => index + 1);

export default function HorecaAcquisitionPanel() {
  const [selected, setSelected] = useState<SalesPeriod>();
  const [employees, setEmployees] = useState<string[]>([]);
  const [fromDay, setFromDay] = useState<number>();
  const [toDay, setToDay] = useState<number>();
  const [data, setData] = useState<HorecaAcquisition>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    salesPerformanceApi.acquisition({ year: selected?.year, month: selected?.month, employees, fromDay, toDay }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) { setData(undefined); setError(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, employees, fromDay, toDay]);

  const dates = data?.earliest && data.latest
    ? Array.from({ length: key(data.latest) - key(data.earliest) + 1 }, (_, i) => key(data.latest!) - i)
      .map(i => ({ year: Math.floor(i / 12), month: i % 12 + 1 }))
    : [];
  const totals = loading ? null : data?.totals;
  usePageTraceFilters({
    acquisitionEmployees: employees, salesPeriod: data?.period ? [String(data.period.year), String(data.period.month)] : [],
    acquisitionDays: fromDay !== undefined || toDay !== undefined ? [String(fromDay ?? 1), String(toDay ?? 31)] : [],
  });
  const trend = data?.trend ?? [];
  return (
    <Box component="section" aria-labelledby="horeca-acquisition-title" sx={{ my: 3 }}>
      <Typography id="horeca-acquisition-title" variant="h5" gutterBottom>جذب مشتری هورکا</Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 1.5 }}>
        <TextField select size="small" label="دورهٔ جذب" value={data?.period ? key(data.period) : ""} sx={{ minWidth: 155 }} disabled={!dates.length} onChange={e => {
          setSelected(dates.find(p => key(p) === Number(e.target.value)));
        }}>
          {dates.map(p => <MenuItem key={key(p)} value={key(p)}>{label(p)}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="از روز" value={fromDay ?? ""} sx={{ minWidth: 110 }} onChange={e => setFromDay(e.target.value === "" ? undefined : Number(e.target.value))}>
          <MenuItem value="">آغاز ماه</MenuItem>
          {dayOptions.filter(day => day <= (toDay ?? 31)).map(day => <MenuItem key={day} value={day}>{formatInt(day)}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="تا روز" value={toDay ?? ""} sx={{ minWidth: 120 }} onChange={e => setToDay(e.target.value === "" ? undefined : Number(e.target.value))}>
          <MenuItem value="">پایان پوشش</MenuItem>
          {dayOptions.filter(day => day >= (fromDay ?? 1)).map(day => <MenuItem key={day} value={day}>{formatInt(day)}</MenuItem>)}
        </TextField>
      </Stack>
      <InsightFilters filters={[{ label: "ویزیتور جذب", options: data?.employees ?? [], value: employees, onChange: setEmployees }]} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>داده‌های جذب مشتری بارگیری نشد.</Alert>}
      {!loading && !error && !totals && <Alert severity="info" sx={{ mb: 2 }}>برای این دوره سابقهٔ فروش هورکا در دسترس نیست.</Alert>}
      {totals && totals.toDay < totals.fromDay && <Alert severity="info" sx={{ mb: 2 }}>بازهٔ انتخابی بعد از آخرین روز دارای داده است.</Alert>}
      <Grid container spacing={1.5} sx={{ mb: 1.5 }}>
        {[
          ["مشتری جدید", formatInt(totals?.newCustomers)],
          ["خریدار یکتا", formatInt(totals?.buyers)],
          ["سایر خریداران", formatInt(totals?.otherBuyers)],
          ["نرخ جذب", formatPercent(totals?.ratePct)],
          ["رشد جذب نسبت به ماه قبل", formatPercent(totals?.growthPct)],
        ].map(([title, value]) => (
          <Grid key={title} size={{ xs: 6, md: 4, lg: 2.4 }}>
            <Paper sx={{ p: 1.75, height: "100%" }}>
              <Typography color="text.secondary">{title}</Typography>
              <Typography variant="h6" fontWeight={800}>{loading ? "…" : value}</Typography>
            </Paper>
          </Grid>
        ))}
      </Grid>
      <ChartCard title="روند تعداد مشتری جدید و رشد جذب" height={340} loading={loading} empty={!trend.length}>
        <InsightMultiSeriesChart labels={trend.map(label)} series={[
          { name: "مشتری جدید", data: trend.map(p => p.newCustomers), type: "bar", color: "#51B7AD" },
          { name: "رشد ماهانه", data: trend.map(p => p.growthPct), yAxisIndex: 1, color: "#D4A24C" },
        ]} valueFormatter={formatInt} secondaryFormatter={formatPercent} />
      </ChartCard>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {totals && totals.toDay >= totals.fromDay && `بازهٔ ${formatInt(totals.fromDay)} تا ${formatInt(totals.toDay)} ${label(totals)}. `}
        خریدار یکتا هر کد مشتری است که در این دوره خرید معتبر داشته است. مشتری جدید اولین خرید ثبت‌شده در کل سابقهٔ کانال هورکا را در همین دوره انجام داده است.
        رشد بازهٔ ناقص با روزهای متناظر ماه قبل سنجیده می‌شود.
      </Typography>
    </Box>
  );
}
