import { useEffect, useState } from "react";
import { Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { apiClient } from "../../lib/api/client";
import { useAuthStore } from "../../app/store/authStore";
import { formatInt } from "../../lib/format";
import type { MarketProduct } from "./marketData";
import { responsiveTableLayout } from "../../components/common/responsiveTableLayout";

export type AudienceObservation = {
  day: string; checkedAt: string; score: number | null; ratingCount: number | null; reviewCount: number | null;
  hasDescription: boolean; hasImage: boolean; hasReturnPolicy: boolean;
};
type MarketCheck = { status: "available" | "unavailable" | "listed" | "error"; amount: number | null; checkedAt: string; error: string | null };
export type WatchItem = {
  id: string; url: string; lastCheck: MarketCheck | null; lastValid: MarketCheck | null; previousPrice: number | null;
  audience?: AudienceObservation | null; previousAudience?: AudienceObservation | null;
};
type WatchState = { enabled: boolean; run: { day: string; state: "running" | "finished"; startedAt: string; finishedAt: string | null } | null; items: WatchItem[] };
type HistoryPoint = Pick<MarketCheck, "status" | "amount"> & { day: string };
const timestamp = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran",
});
const dayStamp = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tehran" });
const formatDate = (value?: string | null) => value ? timestamp.format(new Date(value)) : "—";
const toman = (value?: number | null) => value == null ? "—" : formatInt(value) + " تومان";

export function useMarketWatch() {
  const [state, setState] = useState<WatchState | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const { data } = await apiClient.get<WatchState>("/market-watch", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setState(data);
        setError(false);
        if (data.run?.state === "running") timer = setTimeout(read, 5000);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [attempt]);
  return { state, error, reload: () => setAttempt((value) => value + 1) };
}

export function applyMarketWatch(row: MarketProduct, watch?: WatchItem): MarketProduct {
  const valid = watch?.lastValid;
  if (!watch || !valid) return row;
  return { ...row, price: valid.amount === null ? undefined : { amount: valid.amount, currency: "IRT", kind: "offer" },
    source: { title: "پایش ایجنت · صفحهٔ محصول", url: watch.url, date: dayStamp.format(new Date(valid.checkedAt)),
      note: row.seller === "کیت‌لاین" ? "آخرین مشاهدهٔ ایجنت از مبلغ پیش از مالیات در صفحهٔ محصول." : "آخرین مشاهدهٔ معتبر از قیمت صفحهٔ محصول." },
    additional: [row.source, ...(row.additional ?? [])] };
}

function label(check?: MarketCheck | null) {
  if (!check) return "هنوز بررسی نشده";
  if (check.status === "available") return "موجود";
  if (check.status === "unavailable") return "ناموجود";
  if (check.status === "listed") return "صفحهٔ کالا تأیید شد";
  return check.error?.startsWith("robots-") ? "دسترسی ماشینی محدود" : "بررسی ناموفق";
}

export function WatchHistory({ watch }: { watch: WatchItem }) {
  const [points, setPoints] = useState<HistoryPoint[] | null>(null);
  const [audience, setAudience] = useState<AudienceObservation[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<HistoryPoint[]>(`/market-watch/${encodeURIComponent(watch.id)}/history`, { signal: controller.signal })
      .then(({ data }) => setPoints(data)).catch(() => { if (!controller.signal.aborted) setError(true); });
    apiClient.get<AudienceObservation[]>(`/market-watch/${encodeURIComponent(watch.id)}/audience`, { signal: controller.signal })
      .then(({ data }) => setAudience(data)).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [watch.id, watch.lastCheck?.checkedAt]);
  return <Stack gap={0.75}>
    <Typography variant="subtitle2">پایش ایجنت · {label(watch.lastCheck)}</Typography>
    <Typography variant="caption" color="text.secondary">آخرین بررسی {formatDate(watch.lastCheck?.checkedAt)} · آخرین مشاهدهٔ معتبر {formatDate(watch.lastValid?.checkedAt)}</Typography>
    {watch.lastCheck?.status === "error" && <Alert severity="warning">منبع در آخرین بررسی تأیید نشد. قیمت یا وضعیت آخرین مشاهدهٔ معتبر را با تاریخ آن بخوانید.</Alert>}
    {error && <Typography variant="caption">دریافت تاریخچه ممکن نشد.</Typography>}
    {points && points.length > 0 && <TableContainer>
      <Table size="small" aria-label="تاریخچهٔ پایش این محصول">
        <TableHead><TableRow><TableCell>روز</TableCell><TableCell>وضعیت</TableCell><TableCell>قیمت</TableCell></TableRow></TableHead>
        <TableBody>{points.map(({ day, status, amount }) => <TableRow key={day}>
          <TableCell>{new Date(`${day}T08:00:00Z`).toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" })}</TableCell>
          <TableCell>{status === "available" ? "موجود" : status === "listed" ? "صفحه تأیید شد" : "ناموجود"}</TableCell><TableCell>{toman(amount)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </TableContainer>}
    {audience.length > 0 && <TableContainer>
      <Table size="small" aria-label="تاریخچهٔ تعامل خریداران">
        <TableHead><TableRow><TableCell>روز</TableCell><TableCell>امتیاز از ۵</TableCell><TableCell>تعداد امتیاز</TableCell><TableCell>تعداد نقد</TableCell></TableRow></TableHead>
        <TableBody>{audience.map((item) => <TableRow key={item.day}>
          <TableCell>{new Date(`${item.day}T08:00:00Z`).toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" })}</TableCell>
          <TableCell>{item.score?.toLocaleString("fa-IR", { maximumFractionDigits: 2 }) ?? "—"}</TableCell>
          <TableCell>{item.ratingCount == null ? "—" : formatInt(item.ratingCount)}</TableCell>
          <TableCell>{item.reviewCount == null ? "—" : formatInt(item.reviewCount)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </TableContainer>}
  </Stack>;
}

export default function MarketWatchPanel({ state, error, reload, products }: ReturnType<typeof useMarketWatch> & { products: MarketProduct[] }) {
  const canRun = useAuthStore((auth) => auth.user?.permissions.includes("data:write") ?? false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const items = state?.items ?? [];
  const verified = items.filter(({ lastCheck }) => lastCheck && lastCheck.status !== "error").length;
  const errors = items.filter(({ lastCheck }) => lastCheck?.status === "error").length;
  const changed = items.filter(({ lastCheck, previousPrice }) => lastCheck?.status === "available" && previousPrice != null && previousPrice !== lastCheck.amount).length;
  const withFeedback = items.filter(({ audience }) => audience && (audience.score !== null || audience.ratingCount !== null || audience.reviewCount !== null)).length;
  async function run() {
    setBusy(true);
    try {
      const { data } = await apiClient.post<{ started: boolean }>("/market-watch/run");
      setNotice(data.started ? "بررسی منابع آغاز شد." : "بررسی امروز انجام شده، در جریان است یا هنوز ۳۰ دقیقه از اجرای قبلی نگذشته است.");
      reload();
    } catch {
      setNotice("شروع بررسی ممکن نشد.");
    } finally { setBusy(false); }
  }
  return <Stack gap={1.5}>
    <Paper sx={{ p: 2 }}>
      <Stack direction={{ xs: "column", md: "row" }} gap={1.5} justifyContent="space-between">
        <Box>
          <Typography variant="h6">پایش روزانهٔ تیم ایجنت‌ها</Typography>
          <Typography variant="body2" color="text.secondary">ایجنت قیمت، موجودی، شواهد تعامل خریداران و اطلاعات منتشرشدهٔ صفحهٔ محصول را ثبت می‌کند. شاخص‌های قیاس روی آخرین مشاهدهٔ قابل استفاده دوباره محاسبه می‌شوند.</Typography>
        </Box>
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button size="small" onClick={reload}>تازه‌سازی وضعیت</Button>
          {canRun && <Button size="small" variant="contained" disabled={busy || !state?.enabled || state.run?.state === "running"} onClick={() => void run()}>اجرای پایش</Button>}
        </Stack>
      </Stack>
      <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.5 }}>
        <Chip label={`محصول تحت پایش · ${formatInt(items.length)}`} />
        <Chip color="success" label={`آخرین بررسی معتبر · ${formatInt(verified)}`} />
        <Chip label={`تغییر قیمت · ${formatInt(changed)}`} />
        <Chip label={`محصول با بازخورد مستند · ${formatInt(withFeedback)}`} />
        {errors > 0 && <Chip color="warning" label={`بررسی ناموفق · ${formatInt(errors)}`} />}
        {state?.run?.state === "running" && <Chip label="در حال بررسی منابع" />}
      </Stack>
      <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 1 }}>
        آخرین اجرای کامل {formatDate(state?.run?.finishedAt)} · پوشش پایش روزانه محدود به محصولات این فهرست است.
      </Typography>
    </Paper>
    {error && <Alert severity="warning">وضعیت ایجنت‌ها از سرور دریافت نشد.</Alert>}
    {state && !state.enabled && <Alert severity="info">پایش خودکار در این استقرار غیرفعال است.</Alert>}
    {notice && <Alert severity="info">{notice}</Alert>}
    <TableContainer component={Paper}>
      <Table size="small" role="table" sx={responsiveTableLayout} aria-label="وضعیت پایش محصولات">
        <TableHead><TableRow><TableCell>محصول</TableCell><TableCell>بررسی منبع</TableCell><TableCell>آخرین قیمت معتبر</TableCell><TableCell>قیمت مشاهدهٔ قبل</TableCell><TableCell>زمان بررسی</TableCell></TableRow></TableHead>
        <TableBody role="rowgroup">{items.map((watch) => {
          const product = products.find(({ id }) => id === watch.id);
          return <TableRow key={watch.id} role="row">
            <TableCell data-wide role="cell"><Typography component="a" href={watch.url} target="_blank" rel="noopener noreferrer" color="primary.light" variant="body2">{product ? `${product.brand} · ${product.name}` : watch.id}</Typography></TableCell>
            <TableCell data-label="بررسی منبع" role="cell">{label(watch.lastCheck)}</TableCell><TableCell data-label="آخرین قیمت معتبر" role="cell">{toman(watch.lastValid?.amount)}</TableCell>
            <TableCell data-label="قیمت مشاهدهٔ قبل" role="cell">{toman(watch.previousPrice)}</TableCell><TableCell data-label="زمان بررسی" role="cell">{formatDate(watch.lastCheck?.checkedAt)}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </TableContainer>
  </Stack>;
}
