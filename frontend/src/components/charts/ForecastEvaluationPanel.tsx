import { Alert, Box, Chip, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import type { ForecastOverview } from "../../lib/api/forecastApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";

export default function ForecastEvaluationPanel({ data }: { data: ForecastOverview | null }) {
  const evaluation = data?.evaluation;
  if (!evaluation || !data) return null;
  const metrics = [["خطای وزنی پیش‌بینی ریالی", formatPercent(evaluation.nominal.wapePct)], ["خطای وزنی پیش‌بینی تعدادی", formatPercent(evaluation.quantity.wapePct)], ["آزمون تاریخی تعداد", formatPercent(evaluation.quantityBacktest.wapePct)], ["ماه‌های سنجیده‌شده", formatInt(evaluation.nominal.count)]];
  return <Paper variant="outlined" sx={{ p: 2.5, my: 2 }}>
    <Typography variant="h6" fontWeight={850} sx={{ mb: 1 }}>پیش‌بینی در برابر واقعیت</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>خطای وزنی برابر مجموع اختلاف مطلق پیش‌بینی و واقعیت، تقسیم بر مجموع قدرمطلق مقادیر واقعی است؛ مقدار کمتر بهتر است.</Typography>
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,1fr)", md: "repeat(4,1fr)" }, gap: 2, mb: 2 }}>{metrics.map(([label, value]) => <Box key={label}><Typography variant="caption" color="text.secondary">{label}</Typography><Typography fontWeight={850}>{value}</Typography></Box>)}</Box>
    <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2 }}><Chip label={`رشد تعدادی ماه کامل: ${formatPercent(data.sales.quantityGrowthPct)}`} /><Chip label={`تورم فرضی ماهانه: ${formatPercent(data.sales.inflationMonthlyPct)}`} /><Chip label={`پیش‌بینی تعداد ماه بعد: ${formatInt(data.sales.quantityForecast[0])}`} /></Box>
    <Typography variant="body2" sx={{ mb: 2 }}>میانگین خطای مطلق ریالی: {formatCompactRial(evaluation.nominal.mae)} · پوشش بازه پیش‌بینی: {formatPercent(evaluation.coveragePct)}</Typography>
    {!evaluation.nominal.count && <Alert severity="info" sx={{ mb: 2 }}>پیش‌بینی‌های جدید ذخیره می‌شوند. پس از ورود داده ماه کامل هدف، خطای پیش‌بینی صادرشده نمایش داده می‌شود؛ آزمون تاریخی جداگانه قابل مشاهده است.</Alert>}
    <Box sx={{ overflowX: "auto" }}><Table size="small"><TableHead><TableRow>{["دوره هدف", "افق", "ریالی پیش‌بینی", "ریالی واقعی", "تعداد پیش‌بینی", "تعداد واقعی", "خطای ریالی"].map((label) => <TableCell key={label} sx={{ whiteSpace: "nowrap" }}>{label}</TableCell>)}</TableRow></TableHead><TableBody>{evaluation.rows.slice(0, 12).map((row) => <TableRow key={row.id}><TableCell>{row.period}</TableCell><TableCell>{formatInt(row.horizon)} ماه</TableCell><TableCell>{formatCompactRial(row.predictedNominal)}</TableCell><TableCell>{row.actualNominal === null ? "در انتظار ماه کامل" : formatCompactRial(row.actualNominal)}</TableCell><TableCell>{formatInt(row.predictedQty)}</TableCell><TableCell>{formatInt(row.actualQty)}</TableCell><TableCell>{formatPercent(row.errorPct)}</TableCell></TableRow>)}</TableBody></Table></Box>
    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>{evaluation.note}</Typography>
    <Typography variant="caption" color="text.secondary" display="block">آزمون تاریخی تعداد: {evaluation.quantityBacktest.model}؛ {formatInt(evaluation.quantityBacktest.count)} دوره آزمون.</Typography>
  </Paper>;
}
