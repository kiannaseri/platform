import { useEffect, useState } from "react";
import { Alert, Box, Chip, Grid, LinearProgress, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { PERSIAN_MONTHS } from "../../app/store/filtersStore";
import { usePageTraceFilters } from "../../app/store/pageTraceStore";
import { SCORE_LABELS, salesPerformanceApi, type SalesPeriod, type SalesScorecards, type SalesScoreType } from "../../lib/api/salesPerformanceApi";
import { formatInt, formatPercent, formatRial } from "../../lib/format";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightFilters from "../../components/insights/InsightFilters";
import InsightDataTable from "../../components/insights/InsightDataTable";


const scoreNumber = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
const score = (n: number | null | undefined) => n == null ? "—" : scoreNumber.format(n);
const periodKey = (value: SalesPeriod) => `${value.year}/${value.month}`;
const periodLabel = (value: SalesPeriod) => `${PERSIAN_MONTHS[value.month - 1]?.label} ${formatInt(value.year).replaceAll("٬", "")}`;
const scores = Object.keys(SCORE_LABELS) as SalesScoreType[];
const weights = [0.4, 0.35, 0.25];
const criteria = ["فروش تعدادی", "فروش ریالی", "جذب مشتری"];

export default function SalesScorecardsPage() {
  const [type, setType] = useState<SalesScoreType>("visitor");
  const [selectedPeriod, setSelectedPeriod] = useState<SalesPeriod>();
  const [entity, setEntity] = useState("");
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<SalesScorecards>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    salesPerformanceApi.scores({ type, year: selectedPeriod?.year, month: selectedPeriod?.month, groups }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) { setData(undefined); setError(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [type, selectedPeriod, groups]);

  const active = data?.type === type ? data : undefined;
  const rows = active?.rows ?? [];
  const rowKey = (r: typeof rows[number]) => JSON.stringify([r.entity, r.center]);
  const card = rows.find(r => rowKey(r) === entity) ?? rows[0];
  const period = active?.period;
  usePageTraceFilters({
    types: [type], entities: card ? [card.entity] : [],
    groups, salesPeriod: period ? [String(period.year), String(period.month)] : [],
  });
  const points = [card?.quantityScore, card?.amountScore, card?.acquisition?.score];

  return (
    <Box>
      <InsightModuleHeader title="کارنامه امتیاز فروش" description="رتبه و جزئیات عملکرد در برابر تارگت تعدادی، مرجع ریالی و جذب مشتری هورکا" source={active?.source ?? "گزارش کل فروش یکپارچه.xlsx"} />
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField select size="small" label="نوع کارنامه" value={type} sx={{ minWidth: 170 }} onChange={e => {
          setType(e.target.value as SalesScoreType);
          setSelectedPeriod(undefined);
          setEntity("");
          setGroups([]);
        }}>
          {scores.map(value => <MenuItem key={value} value={value}>{SCORE_LABELS[value]}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="دورهٔ کارنامه" value={period ? periodKey(period) : ""} sx={{ minWidth: 155 }} disabled={!active?.periods.length} onChange={e => {
          setSelectedPeriod(active?.periods.find(p => periodKey(p) === e.target.value));
          setGroups([]);
        }}>
          {active?.periods.map(p => <MenuItem key={periodKey(p)} value={periodKey(p)}>{periodLabel(p)}</MenuItem>)}
        </TextField>
        <TextField select size="small" label={type === "branch" ? "شعبه" : "فروشنده"} sx={{ minWidth: 210 }} value={card ? rowKey(card) : ""} disabled={!rows.length} onChange={e => setEntity(e.target.value)}>
          {rows.map(r => <MenuItem key={rowKey(r)} value={rowKey(r)}>{r.entity}{r.center ? ` · ${r.center}` : ""}</MenuItem>)}
        </TextField>
      </Stack>
      {loading && <LinearProgress sx={{ mb: 2 }} />}
      {error && <Alert severity="error" sx={{ mb: 2 }}>کارنامه فروش بارگیری نشد.</Alert>}
      {active && !loading && (
        <>
          <InsightFilters filters={[{ label: "گروه کالا", options: active.groups, value: groups, onChange: setGroups }]} />
          {period && active.partial && <Alert severity="info" sx={{ mb: 2 }}>پوشش فروش {periodLabel(period)} تا روز {formatInt(active.latestDay)} است. امتیاز با فروش ثبت‌شده تا همین روز محاسبه شده است.</Alert>}
          {!active.sourceQuantity && <Alert severity="info" sx={{ mb: 2 }}>این نسخه از فروش تعدادی استاندارد پلتفرم استفاده می‌کند. بارگذاری فایل فروش، مقدار منبع اکسل را برای تطبیق با Power BI ثبت می‌کند.</Alert>}
          {period && active.latestDay === null && <Alert severity="info" sx={{ mb: 2 }}>در دورهٔ انتخابی هنوز فروش این کانال ثبت نشده است.</Alert>}
          {!card ? <Alert severity="info">برای این دوره و فیلترها تارگت ثبت‌شده‌ای وجود ندارد.</Alert> : (
            <>
              <Grid container spacing={1.5} sx={{ mb: 2 }}>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Paper sx={{ p: 2, height: "100%" }}>
                    <Typography color="text.secondary">امتیاز کامل</Typography>
                    <Typography variant="h5" fontWeight={800}>{card.completeScore == null ? "—" : `${score(card.completeScore)} از ۱۲۰`}</Typography>
                    <Typography variant="caption" color="text.secondary">امتیاز قابل‌محاسبه {score(card.provisionalScore)} · پوشش مرجع {formatInt(card.referenceGroups)} از {formatInt(card.totalGroups)} گروه</Typography>
                  </Paper>
                </Grid>
                {type === "visitor" ? points.map((value, index) => (
                  <Grid key={criteria[index]} size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper sx={{ p: 2, height: "100%" }}>
                      <Typography color="text.secondary">{criteria[index]}</Typography>
                      <Typography variant="h5" fontWeight={800}>{value == null ? "—" : `${score(value)} از ۱۲۰`}</Typography>
                      <Typography variant="caption" color="text.secondary">وزن {formatPercent(weights[index] * 100)} · سهم {value == null ? "—" : score(value * weights[index])} از {score(120 * weights[index])}</Typography>
                    </Paper>
                  </Grid>
                )) : [
                  ["تحقق تعدادی", formatPercent(card.attainmentPct), `${formatInt(card.actualQty)} از ${formatInt(card.target)} واحد`],
                  ["تحقق مرجع ریالی", formatPercent(card.revenuePct), `مرجع ${formatRial(card.referenceAmount)}`],
                  ["فروش خالص گروه‌های هدف", formatRial(card.actualAmount), ""],
                ].map(([label, value, detail]) => (
                  <Grid key={label} size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper sx={{ p: 2, height: "100%" }}>
                      <Typography color="text.secondary">{label}</Typography>
                      <Typography fontSize="1.2rem" fontWeight={800}>{value}</Typography>
                      <Typography variant="caption" color="text.secondary">{detail}</Typography>
                    </Paper>
                  </Grid>
                ))}
              </Grid>
              {type === "cashier" && !card.center && <Alert severity="warning" sx={{ mb: 2 }}>برای این صندوق‌دار شعبهٔ قطعی در دادهٔ این دوره مشخص نیست.</Alert>}
              {card.acquisition && <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                <Chip label={`خریدار یکتا ${formatInt(card.acquisition.buyers)}`} />
                <Chip label={`مشتری جدید ${formatInt(card.acquisition.newCustomers)}`} />
                <Chip label={`نرخ جذب ${formatPercent(card.acquisition.ratePct)}`} />
                <Chip label={`مرجع سه‌ماههٔ تیم ${formatPercent(card.acquisition.baselinePct)}`} />
              </Stack>}
              <Paper sx={{ mb: 2, p: 2 }}>
                <Typography variant="h6" gutterBottom>رتبه‌بندی امتیاز کامل</Typography>
                <InsightDataTable rows={rows} columns={[
                  { key: "entity", label: "فرد یا شعبه", render: r => r.entity + (r.center ? ` · ${r.center}` : "") },
                  { key: "completeScore", label: "امتیاز کامل از ۱۲۰", render: r => score(r.completeScore) },
                  { key: "provisionalScore", label: "امتیاز قابل‌محاسبه", render: r => score(r.provisionalScore) },
                  { key: "attainmentPct", label: "تحقق تعدادی", render: r => formatPercent(r.attainmentPct) },
                  { key: "referenceGroups", label: "گروه دارای مرجع", render: r => `${formatInt(r.referenceGroups)} از ${formatInt(r.totalGroups)}` },
                ]} />
              </Paper>
              <Paper sx={{ p: 2 }}>
                <Typography variant="h6" gutterBottom>جزئیات گروه کالا · {card.entity}</Typography>
                <InsightDataTable rows={card.details} columns={[
                  { key: "group", label: "گروه کالا" },
                  { key: "actualQty", label: "تعداد واقعی", render: r => formatInt(r.actualQty) },
                  { key: "target", label: "تارگت / اورتارگت", render: r => `${formatInt(r.target)} / ${formatInt(r.stretch)}` },
                  { key: "actualAmount", label: "فروش خالص", render: r => formatRial(r.actualAmount) },
                  { key: "referenceAmount", label: "مرجع ریالی", render: r => formatRial(r.referenceAmount) },
                  { key: "quantityScore", label: "امتیاز تعداد", render: r => score(r.quantityScore) },
                  { key: "amountScore", label: "امتیاز ریال", render: r => score(r.amountScore) },
                  ...(type === "visitor" ? [] : [{ key: "score", label: "امتیاز گروه", render: (r: typeof card.details[number]) => score(r.score) }]),
                ]} />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                  مرجع ریالی هر گروه از تارگت تعدادی و متوسط فروش هر واحد در سه ماه قبل به‌دست می‌آید.
                  {type === "visitor" ? " در هورکا، دمنوش به واحد معادل ۶۰۰ گرم تبدیل می‌شود و گروه‌ها پیش از امتیازدهی جمع می‌شوند." : " وزن ریالی اکسسوری ۷۵٪ و برای سایر گروه‌ها ۵۰٪ است. هر گروه وزن یکسانی در میانگین دارد."}
                </Typography>
              </Paper>
            </>
          )}
        </>
      )}
    </Box>
  );
}
