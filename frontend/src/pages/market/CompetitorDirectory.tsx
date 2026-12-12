import { useState } from "react";
import { Alert, Box, Button, Chip, Grid, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { BarChart3, Boxes, Store } from "lucide-react";
import KpiCard from "../../components/common/KpiCard";
import { formatInt } from "../../lib/format";
import { competitors, segments, surveyDate, teaShopBrand, type Segment } from "./iranMarket";
import { categories, channels, type MarketProduct } from "./marketData";
import { normalizeMarketText } from "./marketMath";
import { SourceLink } from "./TradeAndSourcing";

const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

export default function CompetitorDirectory({ rows, onCompare }: {
  rows: MarketProduct[];
  onCompare: (row: MarketProduct) => void;
}) {
  const [segment, setSegment] = useState<Segment | "all">("all");
  const [query, setQuery] = useState("");
  const [pricedOnly, setPricedOnly] = useState(false);
  const portfolio = new Map<string, MarketProduct[]>();
  for (const row of rows) portfolio.set(row.brand, [...(portfolio.get(row.brand) ?? []), row]);
  const needle = normalizeMarketText(query);
  const result = competitors.filter((rival) => (segment === "all" || rival.segment === segment)
    && normalizeMarketText([rival.brand, rival.position].join(" ")).includes(needle)
    && (!pricedOnly || portfolio.get(rival.brand)?.some((row) => row.price)));
  const counts = Object.keys(segments).map((id) => result.filter((entry) => entry.segment === id).length);

  return <Stack gap={1.75}>
    <Alert severity="info">نقشهٔ رقبای تیشاپ در بازار ایران · بررسی {date.format(new Date(surveyDate))}. حضور ثبت‌شده بر پایهٔ کاتالوگ و کانال عرضه است. تعداد برندهای این نمونه معادل سهم بازار یا فهرست رسمی همهٔ تولیدکنندگان نیست.</Alert>
    <Grid container spacing={1.5}>
      <Grid size={{ xs: 12, sm: 4 }}><KpiCard title="برندهای رقیب مستند" value={formatInt(result.length)} icon={Store} /></Grid>
      <Grid size={{ xs: 6, sm: 4 }}><KpiCard title="رقیب با محصول قیمت‌دار" value={formatInt(result.filter(({ brand }) => portfolio.get(brand)?.some(({ price }) => price)).length)} icon={BarChart3} /></Grid>
      <Grid size={{ xs: 6, sm: 4 }}><KpiCard title="حوزه‌های رقابت پوشش‌داده‌شده" value={formatInt(counts.filter(Boolean).length)} icon={Boxes} /></Grid>
    </Grid>
    <Paper sx={{ p: 2 }}>
      <Stack direction={{ xs: "column", md: "row" }} gap={1.25} alignItems={{ md: "center" }}>
        <TextField size="small" label="جست‌وجوی برند یا جایگاه" value={query} onChange={(e) => setQuery(e.target.value)} />
        <TextField size="small" select label="حوزهٔ رقابت" value={segment} onChange={(e) => setSegment(e.target.value as Segment | "all")} sx={{ minWidth: { md: 220 } }}>
          <MenuItem value="all">همهٔ حوزه‌ها</MenuItem>{Object.entries(segments).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
        </TextField>
        <Button size="small" variant={pricedOnly ? "contained" : "outlined"} aria-pressed={pricedOnly} onClick={() => setPricedOnly(!pricedOnly)}>فقط برندهای قیمت‌دار</Button>
      </Stack>
      <Stack gap={1} sx={{ mt: 2 }} aria-label="نمودار تعداد رقیب مستند بر اساس حوزه">
        {Object.values(segments).map((label, index) => <Box key={label} sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "225px 1fr 36px" }, gap: { xs: .25, md: 1.5 }, alignItems: "center" }}>
          <Typography variant="caption">{label} · {formatInt(counts[index])}</Typography>
          <Box sx={{ bgcolor: "action.hover", borderRadius: 2, minHeight: 8 }}><Box sx={{ borderRadius: 2, minHeight: 8, bgcolor: ["primary.light", "secondary.main", "primary.dark"][index], width: (result.length ? counts[index] / result.length * 100 : 0) + "%" }} /></Box>
        </Box>)}
      </Stack>
    </Paper>
    <Grid container spacing={1.5}>
      {result.map((rival) => {
        const items = portfolio.get(rival.brand) ?? [];
        const sample = items.find((row) => row.price) ?? items[0];
        const badges = [...new Set(items.map((row) => channels[row.channel]))];
        return <Grid key={rival.brand} size={{ xs: 12, md: 6, xl: 4 }} sx={{ minWidth: 0 }}>
          <Paper sx={{ height: "100%", p: 2, borderTop: "2px solid", borderTopColor: "primary.main" }}>
            <Stack gap={.85}>
              <Typography variant="h6" fontWeight={800}>{rival.brand}</Typography>
              <Stack direction="row" gap={.5} flexWrap="wrap">
                <Chip size="small" label={segments[rival.segment]} />
                {badges.map((badge) => <Chip size="small" variant="outlined" key={badge} label={badge} />)}
              </Stack>
              <Typography variant="body2">{rival.position}</Typography>
              <Typography variant="body2" color="text.secondary">{rival.implication}</Typography>
              {items.length > 0 && <Typography variant="caption" color="text.secondary">{formatInt(items.length)} مشاهدهٔ محصول · {formatInt(items.filter(({ price }) => price).length)} قیمت · {[...new Set(items.map(({ category }) => categories[category]))].join("، ")}</Typography>}
              {rival.sources.map((evidence) => <SourceLink key={evidence.url} source={evidence} />)}
              {sample && <Button size="small" onClick={() => onCompare(sample)} sx={{ alignSelf: "start" }}>دیدن محصولات {rival.brand}</Button>}
            </Stack>
          </Paper>
        </Grid>;
      })}
    </Grid>
    {!result.length && <Alert severity="info">برندی با این فیلتر در نمونهٔ پژوهش پیدا نشد.</Alert>}
    <Paper sx={{ p: 2.25 }}>
      <Typography variant="h6" mb={1}>فرضیه‌های قابل آزمون برای {teaShopBrand}</Typography>
      <Stack spacing={1}>
        <Typography variant="body2">۱. در هورکا، قیمت هر سرو را با دوز واقعی و شرایط تحویل بسنجید. قیمت هم‌وزن برای تشخیص فاصلهٔ قیمت مفید است و سود یا کیفیت سرو را تعیین نمی‌کند.</Typography>
        <Typography variant="body2">۲. برای دمنوش‌های مصرف خانگی، پیشنهاد ارزش بستهٔ کوچک و شفافیت ترکیبات را با برندهای کیسه‌ای مقایسه کنید. نرخ خرید مجدد و تعداد نظراتِ هم‌دوره را ثبت کنید.</Typography>
        <Typography variant="body2">۳. در فروشگاه تخصصی، موجودی، اندازهٔ بسته و نوع تسویه می‌توانند بر تصمیم اثر بگذارند. مقایسهٔ قیمت تیشاپ با میانهٔ مشاهده‌شده را کنار آزمون کور و هزینهٔ هر سرو بخوانید.</Typography>
      </Stack>
    </Paper>
  </Stack>;
}
