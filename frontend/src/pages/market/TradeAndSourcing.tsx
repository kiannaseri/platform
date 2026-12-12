import { useState } from "react";
import { Alert, Box, Grid, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import ChartCard from "../../components/charts/ChartCard";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import ReportChart from "../../components/charts/ReportChart";
import { useEchartsTheme, chartPalette } from "../../components/charts/echartsTheme";
import KpiCard from "../../components/common/KpiCard";
import { formatInt, formatPercent } from "../../lib/format";
import { trade, rawTea, type Evidence, type TradeFlow } from "./marketData";
import { parseNumber, procurementCost } from "./marketMath";

const dollar = (n: number | null | undefined) => n == null ? "—" : formatInt(n) + " دلار";
const decimal = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
const rate = (n: number) => Number.isFinite(n) ? decimal.format(n) + " دلار/کیلو" : "—";
export const toman = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "—" : formatInt(n) + " تومان";
export const bare = (n: number) => decimal.format(n);

export function SourceLink({ source, children }: { source: Evidence; children?: string }) {
  return <Typography component="a" variant="caption" href={source.url} target="_blank" rel="noopener noreferrer"
    title={source.note} color="primary.light" sx={{ textDecoration: "underline", textUnderlineOffset: "3px", overflowWrap: "anywhere" }}>
    {children ?? source.title}
  </Typography>;
}

export function TradePanel() {
  const [year, setYear] = useState(2023);
  const [flow, setFlow] = useState<TradeFlow>("imports");
  const [unit, setUnit] = useState<"usd" | "kg">("usd");
  const selected = trade.find((period) => period.year === year)!;
  const data = selected.flows[flow];
  const index = unit === "usd" ? 1 : 2;
  const partners = [...data.partners].sort((a, b) => b[index] - a[index]);
  const chartPartners = [...partners].reverse();
  const unitFormat = unit === "usd" ? dollar : (value: number) => formatInt(value) + " کیلوگرم";
  const coveredPct = data.total && partners.length ? partners.reduce((sum, row) => sum + row[index], 0) / data.total[index - 1] * 100 : null;
  const countryImports = selected.flows.imports.total;
  const countryExports = selected.flows.exports.total;

  return <Stack gap={2}>
    <Stack direction={{ xs: "column", sm: "row" }} gap={1.5}>
      <TextField select size="small" label="دوره و گزارش‌دهنده" value={year} onChange={(e) => setYear(Number(e.target.value))} sx={{ minWidth: { sm: 220 } }}>
        {trade.map((p) => <MenuItem key={p.year} value={p.year}>{formatInt(p.year).replace(/٬/g, "")} · {p.basis === "iran" ? "گزارش مستقیم ایران" : "گزارش شرکای تجاری"}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="مسیر تجارت" value={flow} onChange={(e) => setFlow(e.target.value as TradeFlow)} sx={{ minWidth: { sm: 145 } }}>
        <MenuItem value="imports">ورود به ایران</MenuItem><MenuItem value="exports">خروج از ایران</MenuItem>
      </TextField>
      <TextField select size="small" label="واحد نمودار" value={unit} onChange={(e) => setUnit(e.target.value as "usd" | "kg")} sx={{ minWidth: { sm: 135 } }}>
        <MenuItem value="usd">ارزش · دلار</MenuItem><MenuItem value="kg">وزن · کیلوگرم</MenuItem>
      </TextField>
    </Stack>
    <Alert severity="info" icon={false}>
      HS 0902 · چای. {selected.basis === "iran" ? "جمع‌های ملی طبق گزارش ایران در این دوره‌اند." : "اعداد از گزارش شرکای تجاری استخراج شده‌اند. پوشش کشورها متغیر است و جمع ملی در این نما وجود ندارد."} سهم تجارت هر برند به سند جداگانه نیاز دارد.
    </Alert>
    {countryImports && countryExports && <Grid container spacing={1.5}>
      <Grid size={{ xs: 12, sm: 4 }}><KpiCard title="ارزش واردات" value={dollar(countryImports[0])} subtitle={formatInt(countryImports[1]) + " کیلوگرم"} /></Grid>
      <Grid size={{ xs: 12, sm: 4 }}><KpiCard title="ارزش صادرات" value={dollar(countryExports[0])} subtitle={formatInt(countryExports[1]) + " کیلوگرم"} /></Grid>
      <Grid size={{ xs: 12, sm: 4 }}><KpiCard title="تراز تجاری چای" value={dollar(countryExports[0] - countryImports[0])} subtitle="صادرات منهای واردات" /></Grid>
    </Grid>}
    <Grid container spacing={2} sx={{ alignItems: "stretch" }}>
      <Grid size={{ xs: 12, lg: 6 }} sx={{ minWidth: 0 }}>
        <ChartCard title={flow === "imports" ? "مبادی منتخب تأمین چای ایران" : "مقصدهای منتخب چای ایران"} height={285} empty={!partners.length} emptyMessage="در این دوره فقط جمع ملی قابل نمایش است">
          <SimpleBarChart labels={chartPartners.map((row) => row[0])} values={chartPartners.map((row) => row[index])} valueFormatter={unitFormat} />
        </ChartCard>
      </Grid>
      <Grid size={{ xs: 12, lg: 6 }} sx={{ minWidth: 0 }}>
        <Paper sx={{ p: 2, height: "100%" }}>
          <Stack gap={0.75} alignItems="flex-start">
            <Typography fontWeight={800}>جزئیات تجارت</Typography>
            <SourceLink source={data.source} />
          </Stack>
          {!!partners.length && <TableContainer>
            <Table size="small" aria-label="شرکای تجاری چای">
              <TableHead><TableRow><TableCell>شریک</TableCell><TableCell>دلار</TableCell><TableCell>کیلوگرم</TableCell></TableRow></TableHead>
              <TableBody>{partners.map(([name, value, weight]) => <TableRow key={name}><TableCell>{name}</TableCell><TableCell>{formatInt(value)}</TableCell><TableCell>{formatInt(weight)}</TableCell></TableRow>)}</TableBody>
            </Table>
          </TableContainer>}
          {coveredPct !== null && <Typography variant="caption" color="text.secondary">پوشش شرکای نمایش‌داده‌شده از جمع ملی · {formatPercent(coveredPct)}</Typography>}
        </Paper>
      </Grid>
    </Grid>
  </Stack>;
}

export function ProcurementPanel() {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const [auction, setAuction] = useState("0");
  const [fx, setFx] = useState("");
  const [weight, setWeight] = useState("۵۰۰");
  const [extra, setExtra] = useState("۰");
  const [margin, setMargin] = useState("۲۵");
  const [sales, setSales] = useState("");
  const currentRate = rawTea.series[Number(auction)].values.at(-1)!;
  const scenario = procurementCost({ usdKg: currentRate, fx: parseNumber(fx), weight: parseNumber(weight), extra: parseNumber(extra), margin: parseNumber(margin), sales: parseNumber(sales) });
  const option = {
    textStyle: baseTextStyle, grid: { top: 45, right: 12, bottom: 12, left: 16, containLabel: true },
    legend: { top: 1, type: "scroll", textStyle: baseTextStyle },
    tooltip: { ...tooltipCommon, trigger: "axis", valueFormatter: rate },
    xAxis: { type: "category", data: rawTea.months, ...axisCommon },
    yAxis: { type: "value", min: 0, ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: bare } },
    series: rawTea.series.map((series, i) => ({ name: series.label, type: "line", data: series.values, symbolSize: 8, lineStyle: { width: 3 }, itemStyle: { color: chartPalette[i] } })),
  };
  return <Grid container spacing={2}>
    <Grid size={{ xs: 12, lg: 7 }} sx={{ minWidth: 0 }}>
      <ChartCard title="قیمت جهانی چای در سه حراج · دلار/کیلو" height={310}>
        <ReportChart option={option} style={{ width: "100%", height: "100%" }} notMerge />
      </ChartCard>
      <Box sx={{ px: 1, mt: 1 }}><SourceLink source={rawTea.source} /></Box>
    </Grid>
    <Grid size={{ xs: 12, lg: 5 }} sx={{ minWidth: 0 }}>
      <Paper sx={{ p: 2.5 }}>
        <Stack gap={1.5}>
          <Typography variant="h6" fontWeight={800}>شبیه‌ساز قیمت‌گذاری</Typography>
          <Typography variant="body2" color="text.secondary">قیمت حراج، هزینهٔ برگ را تقریب می‌زند. عوارض، حمل، بسته‌بندی و مواد دیگر را در هزینهٔ تکمیلی وارد کنید.</Typography>
          <TextField select size="small" label="مرجع تأمین · نوامبر ۲۰۲۶" value={auction} onChange={(e) => setAuction(e.target.value)}>
            {rawTea.series.map((s, i) => <MenuItem key={s.label} value={String(i)}>{s.label} · {rate(s.values.at(-1)!)}</MenuItem>)}
          </TextField>
          <TextField size="small" label="نرخ تبدیل دلار به تومان" value={fx} onChange={(e) => setFx(e.target.value)} slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          <TextField size="small" label="وزن خالص بسته (گرم)" value={weight} onChange={(e) => setWeight(e.target.value)} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
          <TextField size="small" label="هزینهٔ تکمیلی هر بسته (تومان)" value={extra} onChange={(e) => setExtra(e.target.value)} slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          <TextField size="small" label="حاشیه سود هدف (درصد از فروش)" value={margin} onChange={(e) => setMargin(e.target.value)} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
          <TextField size="small" label="قیمت فروش پیشنهادی (اختیاری)" value={sales} onChange={(e) => setSales(e.target.value)} slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          {scenario ? <Box sx={{ bgcolor: "action.hover", p: 1.5, borderRadius: 2, display: "grid", gap: 0.5 }} aria-live="polite">
            <Typography variant="body2">هزینهٔ برگ · {toman(scenario.material)}</Typography>
            <Typography variant="body2">هزینهٔ کل فرضی · {toman(scenario.cost)}</Typography>
            <Typography fontWeight={800}>قیمت لازم برای حاشیهٔ هدف · {toman(scenario.floor)}</Typography>
            {scenario.grossMargin !== null && <Typography variant="body2">حاشیهٔ قیمت پیشنهادی · {formatPercent(scenario.grossMargin)}</Typography>}
          </Box> : <Typography variant="caption" color="text.secondary">{fx ? "وزن و هزینه‌ها باید معتبر و حاشیه هدف کمتر از ۱۰۰٪ باشد." : "برای محاسبه، نرخ تبدیل را وارد کنید."}</Typography>}
        </Stack>
      </Paper>
    </Grid>
  </Grid>;
}
