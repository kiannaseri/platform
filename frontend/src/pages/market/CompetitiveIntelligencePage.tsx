import { useMemo, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Grid, MenuItem,
  Paper, Stack, Tab, Tabs, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { ArrowDownToLine, BarChart3, ExternalLink, Plus, Scale, Store, Tag, X } from "lucide-react";
import ChartCard from "../../components/charts/ChartCard";
import KpiCard from "../../components/common/KpiCard";
import { useAuthStore } from "../../app/store/authStore";
import { formatInt, formatPercent } from "../../lib/format";
import { surface } from "../../app/theme/palette";
import { categories, channels, products, type Category, type Channel, type MarketProduct } from "./marketData";
import { loadObservations, makeObservation, median, normalizeMarketText, parseNumber, percentageDelta, pricePerBag, pricePerWeight, toMarketCsv, type ObservationInput } from "./marketMath";
import { iranProducts, teaShopBrand } from "./iranMarket";
import CompetitorDirectory from "./CompetitorDirectory";
import BrandAudiencePanel from "./BrandAudiencePanel";
import MarketWatchPanel, { applyMarketWatch, useMarketWatch, WatchHistory, type WatchItem } from "./MarketWatch";
import ObservationDialog from "./ObservationDialog";
import { responsiveTableLayout } from "../../components/common/responsiveTableLayout";
import { bare, ProcurementPanel, SourceLink, toman, TradePanel } from "./TradeAndSourcing";

const tabLabels = ["بازخورد و جایگاه", "قیمت و محصولات", "نقشهٔ رقبا", "تجارت ایران", "مواد اولیه و قیمت‌گذاری", "پایش ایجنت‌ها"];
const dateFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const torobSearch = "https://torob.com/search/?query=";
const digikalaSearch = "https://www.digikala.com/search/?q=";
const qualityView = (row: MarketProduct) => row.rating ? `${bare(row.rating.score)} از ۵ · ${formatInt(row.rating.count)} امتیاز` : "امتیاز قابل استناد ثبت نشده";
const packageSize = (row: MarketProduct) => [row.grams > 0 ? formatInt(row.grams) + " گرم" : null,
  row.bags ? formatInt(row.bags) + " کیسه" : null].filter(Boolean).join(" · ") || "ثبت نشده";
const normalizedPrice = (row: MarketProduct, basis: number | "bag") => basis === "bag" ? pricePerBag(row) : pricePerWeight(row, basis);

function Price({ row, weight }: { row: MarketProduct; weight?: number | "bag" }) {
  if (!row.price) return <>—</>;
  const amount = weight ? normalizedPrice(row, weight) : row.price.amount;
  return <>{row.price.kind === "from" && amount !== null && "از "}{toman(amount)}</>;
}

function saveCsv(rows: MarketProduct[]) {
  const blob = new Blob([toMarketCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "mindway-market-observations.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function EvidenceDialog({ row, watch, onClose }: { row: MarketProduct; watch?: WatchItem; onClose: () => void }) {
  return <Dialog open onClose={onClose} fullWidth maxWidth="sm">
    <DialogTitle>{row.brand} · {row.name}</DialogTitle>
    <DialogContent>
      <Stack gap={1.5}>
        <Typography color="text.secondary">{categories[row.category]} · {packageSize(row)}</Typography>
        <Typography>فروشنده یا کانال · {row.seller ?? channels[row.channel]}</Typography>
        <Typography>قیمت بسته · <b><Price row={row} /></b></Typography>
        <Typography>ترکیبات · {row.ingredients ?? "اطلاعات ثبت نشده"}</Typography>
        <Typography>مبدأ · {row.origin ?? "اطلاعات ثبت نشده"}</Typography>
        <Typography>بسته‌بندی · {row.package ?? "اطلاعات ثبت نشده"}</Typography>
        <Typography>نظر خریداران · {qualityView(row)}</Typography>
        {row.sellerCount !== undefined && <Typography>فروشندگان مشاهده‌شده · {formatInt(row.sellerCount)}</Typography>}
        {[row.source, ...(row.additional ?? [])].map((source) => <Box key={source.url + source.title + source.date} sx={{ borderTop: 1, borderColor: "divider", pt: 1 }}>
          <Stack direction="row" gap={1} alignItems="baseline" flexWrap="wrap">
            <SourceLink source={source} /><Typography variant="caption" color="text.secondary">{dateFormatter.format(new Date(source.date))}</Typography>
          </Stack>
          {source.note && <Typography variant="caption" color="text.secondary">{source.note}</Typography>}
        </Box>)}
        {watch && <WatchHistory watch={watch} />}
      </Stack>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>بستن</Button></DialogActions>
  </Dialog>;
}

function CompareDialog({ rows, onClose }: { rows: MarketProduct[]; onClose: () => void }) {
  const sharedSegment = new Set(rows.map(({ category }) => category)).size === 1;
  const fields: { label: string; render: (row: MarketProduct) => React.ReactNode }[] = [
    { label: "گروه", render: (row) => categories[row.category] },
    { label: "فروشنده یا کانال", render: (row) => row.seller ?? channels[row.channel] },
    { label: "مشخصات بسته", render: packageSize },
    { label: "قیمت بسته", render: (row) => <Price row={row} /> },
    { label: "قیمت هر کیلو", render: (row) => <Price row={row} weight={1000} /> },
    { label: "قیمت هر کیسه", render: (row) => <Price row={row} weight="bag" /> },
    { label: "ترکیبات", render: (row) => row.ingredients ?? "—" },
    { label: "مبدأ اعلام‌شده", render: (row) => row.origin ?? "—" },
    { label: "بسته‌بندی", render: (row) => row.package ?? "—" },
    { label: "نظر خریداران", render: qualityView },
    { label: "فروشندگان در منبع", render: (row) => formatInt(row.sellerCount) },
    { label: "منبع و تاریخ", render: (row) => <><SourceLink source={row.source} /><br />{dateFormatter.format(new Date(row.source.date))}</> },
  ];
  return <Dialog open onClose={onClose} fullWidth maxWidth="lg">
    <DialogTitle>مقایسهٔ کنار هم محصولات</DialogTitle>
    <DialogContent>
      {!sharedSegment && <Alert severity="info" sx={{ mb: 1.5 }}>برای رتبه‌بندی قیمتی، محصولات یک گروه را کنار هم بگذارید.</Alert>}
      <TableContainer>
        <Table size="small" sx={{ minWidth: 470 }}>
          <TableHead><TableRow><TableCell>معیار</TableCell>{rows.map((row) => <TableCell key={row.id}><b>{row.brand}</b><br />{row.name}</TableCell>)}</TableRow></TableHead>
          <TableBody>{fields.map(({ label, render }) => <TableRow key={label}><TableCell component="th" scope="row">{label}</TableCell>
            {rows.map((row) => <TableCell key={row.id}>{render(row)}</TableCell>)}</TableRow>)}</TableBody>
        </Table>
      </TableContainer>
      <Typography variant="caption" color="text.secondary">امتیاز خریداران بازخورد همان صفحه است. ارزیابی کیفی برگ و عطر به آزمون مستقل نیاز دارد.</Typography>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>بستن مقایسه</Button></DialogActions>
  </Dialog>;
}

export default function CompetitiveIntelligencePage() {
  const account = useAuthStore((state) => state.user?.username ?? "guest");
  return <MarketWorkspace key={account} storageKey={`mindway-market-observations:${account}`} />;
}

function MarketWorkspace({ storageKey }: { storageKey: string }) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down("sm"));
  const [tab, setTab] = useState(0);
  const [observations, setObservations] = useState(() => loadObservations(storageKey));
  const [category, setCategory] = useState<Category>("herbal-loose");
  const [sourceFilter, setSourceFilter] = useState<Channel | "all">("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [sellerFilter, setSellerFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [budget, setBudget] = useState("");
  const [serving, setServing] = useState("۳");
  const [weight, setWeight] = useState<number | "bag">(100);
  const [compare, setCompare] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"compare" | "add" | null>(null);
  const [detail, setDetail] = useState<MarketProduct | null>(null);
  const [notice, setNotice] = useState("");
  const monitoring = useMarketWatch();
  const monitored = useMemo(() => new Map(monitoring.state?.items.map((item) => [item.id, item])), [monitoring.state]);
  const allRows = useMemo(() => [...observations, ...iranProducts, ...products.filter((row) => row.market === "IR")]
    .map((row) => applyMarketWatch(row, monitored.get(row.id))), [observations, monitored]);
  const segment = allRows.filter((row) => row.category === category);
  const brandOptions = [...new Set(segment.map(({ brand }) => brand))];
  const sellerOptions = [...new Set(segment.flatMap(({ seller }) => seller ? [seller] : []))];
  const cap = budget ? parseNumber(budget) : NaN;
  // Retain every dated observation for audit and comparison. Use the latest per exact product/channel for benchmarks.
  const search = normalizeMarketText(query);
  const segmentMatches = segment.filter((row) => (brandFilter === "all" || row.brand === brandFilter)
    && (sourceFilter === "all" || row.channel === sourceFilter)
    && (sellerFilter === "all" || sellerFilter === row.seller)
    && normalizeMarketText([row.brand, row.name, row.origin, row.ingredients].join(" ")).includes(search));
  const withinBudget = (row: MarketProduct) => !Number.isFinite(cap) || (row.price !== undefined && row.price.amount <= cap);
  const rows = segmentMatches.filter(withinBudget);
  const latest = new Map<string, MarketProduct>();
  for (const row of segmentMatches) {
    const key = JSON.stringify([row.brand, row.name, row.grams, row.bags, row.channel, row.seller]);
    const existing = latest.get(key);
    if (!existing || row.source.date > existing.source.date) latest.set(key, row);
  }
  const comparable = [...latest.values()].filter(withinBudget).flatMap((row) => {
    const value = normalizedPrice(row, weight);
    return value !== null && row.price?.currency === "IRT" ? [{ row, value }] : [];
  }).sort((a, b) => a.value - b.value);
  const benchmark = median(comparable.map(({ value }) => value));
  const chartRows = comparable.length <= 15 ? comparable : [...comparable.slice(0, 10), ...comparable.slice(10).filter(({ row }) => row.brand === teaShopBrand).slice(0, 5)];
  const kitlinePeers = new Map<string, number[]>();
  const ownOffers: number[] = [];
  const liveKitlineDates = comparable.filter(({ row }) => row.seller === "کیت‌لاین" && monitored.get(row.id)?.lastCheck?.status === "available")
    .map(({ row }) => row.source.date).sort();
  const benchmarkDay = liveKitlineDates.at(-1);
  for (const { row, value } of comparable) {
    if (row.seller !== "کیت‌لاین" || row.price?.kind !== "offer" || row.personal) continue;
    if (benchmarkDay && (row.source.date !== benchmarkDay || monitored.get(row.id)?.lastCheck?.status !== "available")) continue;
    if (row.brand === teaShopBrand) ownOffers.push(value);
    else kitlinePeers.set(row.brand, [...(kitlinePeers.get(row.brand) ?? []), value]);
  }
  const ownMedian = median(ownOffers);
  const peerMedian = kitlinePeers.size >= 2 ? median([...kitlinePeers.values()].map((values) => median(values)!)) : null;
  const unitLabel = weight === "bag" ? "هر کیسه" : `${formatInt(weight)} گرم`;
  const selection = allRows.filter((row) => compare.includes(row.id));
  const torobLink = torobSearch + encodeURIComponent([brandFilter === "all" ? "" : brandFilter, categories[category]].filter(Boolean).join(" "));
  const digiLink = digikalaSearch + encodeURIComponent([brandFilter === "all" ? "" : brandFilter, categories[category]].filter(Boolean).join(" "));

  function changeSegment(nextCategory: Category) {
    setCategory(nextCategory);
    setBrandFilter("all");
    setSourceFilter("all");
    setSellerFilter("all");
    setWeight(nextCategory === "herbal-bag" || nextCategory === "teabag" ? "bag" : 100);
    setBudget("");
  }

  function store(input: ObservationInput) {
    const id = "observation-" + globalThis.crypto.randomUUID();
    const row = makeObservation(input, id);
    const current: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    localStorage.setItem(storageKey, JSON.stringify([{ id, input }, ...(Array.isArray(current) ? current : [])].slice(0, 150)));
    setObservations(loadObservations(storageKey));
    setQuery("");
    changeSegment(row.category);
    setTab(1);
    setNotice("مشاهدهٔ جدید به تحلیل اضافه شد.");
    setDialog(null);
  }

  return <Stack gap={2.25} sx={{ maxWidth: 1540, mx: "auto", minWidth: 0 }}>
    <Paper sx={{ p: { xs: 2, sm: 3 }, bgcolor: surface.glass, borderRadius: 2, backgroundImage: "linear-gradient(120deg, rgba(119,66,201,0.17), transparent 68%)" }}>
      <Stack direction={{ xs: "column", sm: "row" }} gap={2} alignItems={{ sm: "center" }} justifyContent="space-between">
        <Box>
          <Typography component="h1" variant="h4" fontWeight={850} sx={{ fontSize: { xs: "1.6rem", md: "2rem" } }}>تحلیل رقبا</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>رصد چای و دمنوش ایران · هورکا، خرده‌فروشی و محصولات تیشاپ</Typography>
        </Box>
        <Button onClick={() => setDialog("add")} variant="contained" startIcon={<Plus size={18} />} sx={{ alignSelf: { xs: "flex-start", sm: "center" } }}>ثبت مشاهده</Button>
      </Stack>
    </Paper>
    {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}
    <Tabs value={tab} onChange={(_, value: number) => setTab(value)} variant={narrow ? "fullWidth" : "scrollable"} scrollButtons={narrow ? false : "auto"}
      aria-label="بخش‌های تحلیل رقبا" sx={{
        "& .MuiTabs-list": { display: { xs: "grid", sm: "flex" }, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
        "& .MuiTabs-indicator": { display: { xs: "none", sm: "block" } },
        "& .MuiTab-root": { minWidth: 0, px: { xs: 1, sm: 2 }, whiteSpace: "normal", overflowWrap: "anywhere", borderBottom: { xs: "2px solid transparent", sm: 0 } },
        "& .Mui-selected": { borderBottomColor: { xs: "primary.main", sm: "transparent" } },
      }}>
      {tabLabels.map((label, index) => <Tab key={label} id={`market-tab-${index}`} aria-controls={`market-panel-${index}`} label={label} />)}
    </Tabs>
    <Box role="tabpanel" id={`market-panel-${tab}`} aria-labelledby={`market-tab-${tab}`}>
      {tab === 0 && <BrandAudiencePanel products={allRows} monitored={monitored} onProduct={setDetail} />}
      {tab === 1 && <Stack gap={1.75}>
        <Paper sx={{ p: 1.75 }}>
          <Box sx={{ display: "grid", gap: 1.25, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0,1fr))", xl: "1fr 1.15fr 0.9fr 1fr 1.4fr 1.2fr" } }}>
            <TextField select size="small" label="گروه محصول" value={category} onChange={(e) => changeSegment(e.target.value as Category)}>
              {Object.entries(categories).map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="برند" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <MenuItem value="all">همهٔ برندها</MenuItem>{brandOptions.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="کانال" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as Channel | "all")}>
              <MenuItem value="all">همهٔ کانال‌ها</MenuItem>{Object.entries(channels).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="فروشنده" value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)}>
              <MenuItem value="all">همهٔ فروشندگان</MenuItem>{sellerOptions.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </TextField>
            <TextField size="small" label="جست‌وجوی محصول یا مواد اولیه" value={query} onChange={(e) => setQuery(e.target.value)} />
            <TextField size="small" label="سقف قیمت بسته (تومان)" value={budget} error={Boolean(budget) && !Number.isFinite(cap)}
              slotProps={{ htmlInput: { inputMode: "decimal" } }} onChange={(e) => setBudget(e.target.value)} />
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.25 }}>
            <Button component="a" size="small" href={torobLink} target="_blank" rel="noopener noreferrer" endIcon={<ExternalLink size={14} />}>جست‌وجو در ترب</Button>
            <Button component="a" size="small" href={digiLink} target="_blank" rel="noopener noreferrer" endIcon={<ExternalLink size={14} />}>جست‌وجو در دیجی‌کالا</Button>
          </Stack>
        </Paper>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 6, md: 3 }}><KpiCard title="برند در نمونه" value={formatInt(new Set(rows.map((row) => row.brand)).size)} icon={Store} /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><KpiCard title="محصول و کانال قیمت‌دار" value={formatInt(comparable.length)} icon={Tag} /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><KpiCard title={`میانهٔ قیمت / ${unitLabel}`} value={toman(benchmark)} icon={BarChart3} /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><KpiCard title="دامنهٔ قیمت نسبت به کف" value={formatPercent(comparable.length > 1 ? percentageDelta(comparable.at(-1)!.value, comparable[0].value) : null)} icon={Scale} /></Grid>
        </Grid>
        {ownMedian !== null && peerMedian !== null && <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight={800}>تیشاپ در برابر هم‌گروه‌های کیت‌لاین</Typography>
          <Grid container spacing={1.5} sx={{ mt: .25 }}>
            <Grid size={{ xs: 12, sm: 4 }}><KpiCard title={`تیشاپ / ${unitLabel}`} value={toman(ownMedian)} icon={Tag} /></Grid>
            <Grid size={{ xs: 6, sm: 4 }}><KpiCard title={`میانهٔ ${formatInt(kitlinePeers.size)} برند رقیب`} value={toman(peerMedian)} icon={Store} /></Grid>
            <Grid size={{ xs: 6, sm: 4 }}><KpiCard title="فاصلهٔ قیمت تیشاپ" value={formatPercent(percentageDelta(ownMedian, peerMedian))} icon={Scale} /></Grid>
          </Grid>
          <Typography variant="caption" color="text.secondary">در فیلتر جاری و فروشندهٔ یکسان، ابتدا میانهٔ محصولات هر برند و سپس میانهٔ برندهای رقیب محاسبه می‌شود. وزن برابر به هر برند داده می‌شود. ترکیب و کیفیت حسی می‌تواند متفاوت باشد.</Typography>
          {weight !== "bag" && <Stack direction={{ xs: "column", sm: "row" }} gap={1.25} alignItems={{ sm: "center" }} sx={{ mt: 1.5 }}>
            <TextField size="small" label="دوز هر سرو (گرم)" value={serving} onChange={(e) => setServing(e.target.value)}
              slotProps={{ htmlInput: { inputMode: "decimal" } }} error={!(parseNumber(serving) > 0 && parseNumber(serving) <= 100)} />
            {parseNumber(serving) > 0 && parseNumber(serving) <= 100 && <Typography variant="body2">
              هزینهٔ مادهٔ هر سرو · تیشاپ <b>{toman(ownMedian / weight * parseNumber(serving))}</b> · میانهٔ رقبا <b>{toman(peerMedian / weight * parseNumber(serving))}</b>
            </Typography>}
          </Stack>}
        </Paper>}
        <ChartCard title="مقایسهٔ قیمت در گروه انتخابی" height={Math.max(240, Math.min(540, 20 + chartRows.length * 43))}
          empty={!comparable.length} emptyMessage="برای این فیلتر قیمت ثبت نشده است"
          action={<TextField label="مبنای قیمت" select value={weight} size="small" sx={{ minWidth: 115 }} onChange={(e) => setWeight(e.target.value === "bag" ? "bag" : Number(e.target.value))}>
            <MenuItem value={100}>۱۰۰ گرم</MenuItem><MenuItem value={500}>۵۰۰ گرم</MenuItem><MenuItem value={1000}>۱ کیلوگرم</MenuItem>
            {segment.some(({ bags }) => bags) && <MenuItem value="bag">هر کیسه</MenuItem>}
          </TextField>}>
          <Stack gap={.85} sx={{ height: "100%", overflowY: "auto", px: .5 }}>
            {chartRows.map(({ row, value }) => <Button key={row.id} onClick={() => setDetail(row)}
              sx={{ display: "grid", gridTemplateColumns: "1fr auto", gap: .5, textAlign: "start", minHeight: 34 }}>
              <Typography variant="caption" color="text.primary">{row.brand} · {row.name}</Typography>
              <Typography variant="caption" color="text.primary" noWrap>{row.price?.kind === "from" && "از "}{toman(value)}</Typography>
              <Box sx={{ gridColumn: "1 / -1", bgcolor: "action.hover", borderRadius: 2, minHeight: 6 }}>
                <Box sx={{ bgcolor: row.brand === teaShopBrand ? "secondary.main" : "primary.light", borderRadius: 2, minHeight: 6, width: 100 * value / comparable.at(-1)!.value + "%" }} />
              </Box>
            </Button>)}
          </Stack>
        </ChartCard>
        <Typography variant="caption" color="text.secondary">
          مبالغ به تومان بدون هزینهٔ ارسال‌اند. برای دیدن ترکیبات، نظر خریدار و منبع روی هر محصول بزنید.
          {comparable.length > 15 ? " نمودار ده گزینهٔ ارزان‌تر و حداکثر پنج مشاهدهٔ دیگر از تیشاپ را نشان می‌دهد. جدول همهٔ مشاهدات منتخب را دارد." : ""}
        </Typography>
        <Paper sx={{ p: { xs: 1.25, sm: 2 }, minWidth: 0 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap" sx={{ mb: 1 }}>
            <Typography variant="subtitle1" fontWeight={800}>شواهد و جزئیات محصول</Typography>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button size="small" startIcon={<ArrowDownToLine size={15} />} disabled={!rows.length} onClick={() => saveCsv(rows)}>CSV</Button>
              <Button size="small" variant="contained" startIcon={<Scale size={14} />} disabled={selection.length < 2}
                onClick={() => setDialog("compare")}>مقایسهٔ انتخاب‌ها · {formatInt(selection.length)}</Button>
            </Stack>
          </Stack>
          {selection.length > 0 && <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ mb: 1 }}>
            {selection.map((row) => <Chip size="small" key={row.id} label={row.brand + " · " + row.name} onDelete={() => setCompare((ids) => ids.filter((id) => id !== row.id))} />)}
          </Stack>}
          <TableContainer>
            <Table size="small" role="table" sx={responsiveTableLayout} aria-label="محصولات رقیب">
              <TableHead><TableRow><TableCell>انتخاب</TableCell><TableCell>محصول</TableCell><TableCell>وزن / تعداد</TableCell><TableCell>قیمت بسته</TableCell>
                <TableCell>قیمت {unitLabel}</TableCell><TableCell>نظر خریداران</TableCell><TableCell>کانال و تاریخ</TableCell></TableRow></TableHead>
              <TableBody role="rowgroup">{rows.map((row) => <TableRow key={row.id} role="row" hover>
                <TableCell data-label="انتخاب" role="cell"><Checkbox size="small" checked={compare.includes(row.id)} disabled={compare.length >= 3 && !compare.includes(row.id)}
                  onChange={(_, checked) => setCompare((ids) => checked ? [...ids, row.id] : ids.filter((id) => id !== row.id))}
                  slotProps={{ input: { "aria-label": `انتخاب ${row.brand} ${row.name}` } }} /></TableCell>
                <TableCell data-label="محصول" role="cell"><Button size="small" onClick={() => setDetail(row)} sx={{ textAlign: "start" }}>{row.brand} · {row.name}</Button>
                  {row.personal && <Typography variant="caption" display="block" color="text.secondary">ثبت شخصی</Typography>}</TableCell>
                <TableCell data-label="وزن / تعداد" role="cell">{packageSize(row)}</TableCell><TableCell data-label="قیمت بسته" role="cell"><Price row={row} />
                  {monitored.get(row.id)?.lastValid?.status === "unavailable" && <Typography variant="caption" display="block">ناموجود در مشاهدهٔ ایجنت</Typography>}
                  {monitored.get(row.id)?.lastCheck?.status === "error" && <Typography variant="caption" display="block" color="warning.main">آخرین بررسی ناموفق</Typography>}
                </TableCell><TableCell data-label={`قیمت ${unitLabel}`} role="cell"><Price row={row} weight={weight} /></TableCell>
                <TableCell data-label="نظر خریداران" role="cell">{row.rating ? qualityView(row) : "—"}</TableCell>
                <TableCell data-label="کانال و تاریخ" data-wide role="cell"><SourceLink source={row.source}>{row.seller ?? channels[row.channel]}</SourceLink><br /><Typography variant="caption">{dateFormatter.format(new Date(row.source.date))}</Typography></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </TableContainer>
          {!rows.length && <Typography sx={{ p: 2 }} color="text.secondary">محصولی با این فیلتر پیدا نشد.</Typography>}
          {selection.length >= 3 && <Button size="small" onClick={() => setCompare([])} startIcon={<X size={14} />}>پاک کردن انتخاب‌ها</Button>}
        </Paper>
      </Stack>}
      {tab === 2 && <CompetitorDirectory rows={allRows} onCompare={(row) => {
        changeSegment(row.category);
        setQuery("");
        setBrandFilter(row.brand);
        setTab(1);
      }} />}
      {tab === 3 && <TradePanel />}
      {tab === 4 && <ProcurementPanel />}
      {tab === 5 && <MarketWatchPanel {...monitoring} products={allRows} />}
    </Box>
    {dialog === "add" && <ObservationDialog initialCategory={category} onClose={() => setDialog(null)} onSave={store} />}
    {dialog === "compare" && <CompareDialog rows={selection} onClose={() => setDialog(null)} />}
    {detail && <EvidenceDialog row={detail} watch={monitored.get(detail.id)} onClose={() => setDetail(null)} />}
  </Stack>;
}
