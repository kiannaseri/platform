import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Chip, Grid, LinearProgress, Paper, TextField, Typography } from "@mui/material";
import { ArchiveRestore, BrainCircuit, CheckCircle2, CircleX, DatabaseZap, FileSpreadsheet, History, RefreshCw, ShieldCheck, UploadCloud } from "lucide-react";
import { dataManagementApi, type AssistantFeedback, type AuditEntry, type TshopRefreshResult, type TshopRefreshStatus, type TshopSourceKey, type TshopSourceStatus } from "../../lib/api/dataManagementApi";
import { brand, surface } from "../../app/theme/palette";
import { formatInt } from "../../lib/format";
import { useAuthStore } from "../../app/store/authStore";
import { pollTshopRefreshStatus } from "../../lib/api/tshopRefreshPoller";
import StorageStatusPanel from "../../components/management/StorageStatusPanel";

const SOURCE_LABELS: Record<TshopSourceKey, { title: string; purpose: string }> = {
  sales: { title: "فروش یکپارچه", purpose: "فروش، تارگت‌ها، مشتری هورکا، سبد خرید و ایکامرس" },
  pnlDetail: { title: "سودآوری تفصیلی", purpose: "سود و زیان ویزیتور، محصول، مشتری و مرکز فروش" },
  receivables: { title: "مانده مطالبات", purpose: "مانده، وصول، سن بدهی و صف پیگیری" },
  pnlSummary: { title: "سود و زیان کل", purpose: "فروش، بهای تمام‌شده، هزینه، حقوق و سود خالص" },
  club: { title: "باشگاه مشتریان", purpose: "وفاداری، امتیاز، LRFM و تکرار خرید" },
};

function localDate(value: string | null) {
  return value ? new Date(value).toLocaleString("fa-IR") : "هنوز بارگذاری نشده";
}

function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error && "response" in error) {
    const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
    if (message) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function DataManagementPage() {
  const canGovern = useAuthStore((state) => state.user?.permissions.includes("governance:write") ?? false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedKey = useRef<TshopSourceKey | null>(null);
  const [sources, setSources] = useState<TshopSourceStatus[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastBuild, setLastBuild] = useState<TshopRefreshResult | null>(null);
  const [refreshStatus, setRefreshStatus] = useState<TshopRefreshStatus | null>(null);
  const [pollingWarning, setPollingWarning] = useState<string | null>(null);
  const [contextTitle, setContextTitle] = useState("");
  const [contextSummary, setContextSummary] = useState("");
  const [contextSource, setContextSource] = useState("");
  const [contextExpires, setContextExpires] = useState("");
  const [pendingFeedback, setPendingFeedback] = useState<AssistantFeedback[]>([]);

  const reload = useCallback(async () => {
    const [sourceRows, auditRows, feedbackRows, status] = await Promise.all([
      dataManagementApi.tshopSources(), dataManagementApi.audit(),
      canGovern ? dataManagementApi.feedback("pending") : Promise.resolve([]),
      dataManagementApi.tshopRefreshStatus(),
    ]);
    setSources(sourceRows);
    setAudit(auditRows);
    setPendingFeedback(feedbackRows);
    setRefreshStatus(status);
    if (status.result && !status.result.unchanged) setLastBuild(status.result);
  }, [canGovern]);

  useEffect(() => { reload().catch(() => setError("دریافت وضعیت منابع داده انجام نشد.")); }, [reload]);
  useEffect(() => {
    if (refreshStatus?.inProgress) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        if (!document.hidden) {
          const status = await dataManagementApi.tshopRefreshStatus();
          if (active) {
            setRefreshStatus(status);
            if (status.result?.dataVersion && !status.result.unchanged && status.result.dataVersion !== lastBuild?.dataVersion) {
              await reload();
            }
          }
        }
      } catch {
        // A temporary disconnect will be retried on the next check.
      } finally {
        if (active) timer = setTimeout(() => void check(), 30_000);
      }
    }
    timer = setTimeout(() => void check(), 30_000);
    return () => { active = false; clearTimeout(timer); };
  }, [refreshStatus?.inProgress, lastBuild?.dataVersion, reload]);
  useEffect(() => {
    if (!refreshStatus?.inProgress) return;
    let cancelled = false;
    void pollTshopRefreshStatus({
      fetchStatus: dataManagementApi.tshopRefreshStatus,
      isCancelled: () => cancelled,
      onStatus: (status) => {
        setRefreshStatus(status);
        setPollingWarning(null);
        if (status.result && !status.result.unchanged) setLastBuild(status.result);
        if (status.phase === "completed") {
          setError(null);
          if (!status.result?.unchanged) setNotice("دیتابیس مدیریتی بازسازی شد و تحلیل ایجنت‌ها برای نسخه جدید آغاز شد.");
          void reload().catch(() => setPollingWarning("بازسازی موفق بود؛ تازه‌سازی فهرست منابع موقتاً انجام نشد."));
        }
        if (status.phase === "failed") setError(status.error ?? "بازسازی داده ناموفق بود؛ فایل قبلی بازیابی شد.");
      },
      onTransientError: (failures) => {
        if (failures >= 3) {
          setPollingWarning("ارتباط با سرور هنگام پردازش سنگین موقتاً کند شده است؛ بازسازی در سرور ادامه دارد و وضعیت خودکار دوباره بررسی می‌شود.");
        }
      },
      onTimeout: () => setPollingWarning("زمان پردازش طولانی شده است. بازسازی متوقف نشده؛ برای دریافت آخرین وضعیت صفحه را تازه کنید."),
    });
    return () => { cancelled = true; };
  }, [refreshStatus?.inProgress, reload]);

  function chooseFile(key: TshopSourceKey) {
    selectedKey.current = key;
    inputRef.current?.click();
  }

  async function upload(file: File) {
    const key = selectedKey.current;
    if (!key) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("فقط فایل Excel با پسوند XLSX پذیرفته می‌شود.");
      const result = await dataManagementApi.uploadTshopSource(key, await file.arrayBuffer());
      setSources((current) => {
        const found = current.some((source) => source.key === result.source.key);
        return found
          ? current.map((source) => source.key === result.source.key ? result.source : source)
          : [...current, result.source];
      });
      setRefreshStatus(result.refreshStatus);
      setPollingWarning(null);
      setNotice(result.refreshScheduled
        ? "فایل دریافت شد؛ بازسازی گزارش‌ها در پس‌زمینه انجام می‌شود و می‌توانید وضعیت را همین‌جا ببینید."
        : result.waitingForSources
          ? "فایل ذخیره شد. با دریافت همه منابع، نخستین دیتابیس گزارش ساخته می‌شود."
          : "فایل ذخیره شد؛ برای مشاهده وضعیت، چند لحظه بعد دوباره بروزرسانی را بررسی کنید.");
      // پاسخ موفق آپلود نتیجه‌ی قطعی ذخیره فایل است. دریافت‌های تکمیلی نباید
      // در زمان درگیری سرور با ETL، این موفقیت را به‌اشتباه به خطای آپلود تبدیل کنند.
      if (!result.refreshScheduled) void reload().catch(() => undefined);
    } catch (caught) {
      setError(errorMessage(caught, "بارگذاری فایل انجام نشد."));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function rebuild() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const response = await dataManagementApi.rebuildTshop();
      setRefreshStatus(response.status);
      setPollingWarning(null);
      setNotice("بازسازی همه گزارش‌ها در پس‌زمینه آغاز شد؛ این صفحه وضعیت را خودکار پیگیری می‌کند.");
    } catch (caught) {
      setError(errorMessage(caught, "بازسازی داده انجام نشد."));
    } finally { setBusy(false); }
  }

  async function rollback() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await dataManagementApi.rollbackTshop();
      setLastBuild(result);
      setNotice("دیتابیس به نسخه سالم قبلی بازگردانی و تحلیل مجدد آغاز شد.");
      await reload();
    } catch (caught) {
      setError(errorMessage(caught, "بازگردانی نسخه قبلی انجام نشد."));
    } finally { setBusy(false); }
  }

  async function saveExternalContext() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const expiresAt = new Date(contextExpires);
      if (!contextTitle.trim() || !contextSummary.trim() || !contextSource.trim() || !Number.isFinite(expiresAt.valueOf())) throw new Error("عنوان، خلاصه، منبع و تاریخ انقضا را کامل کنید.");
      await dataManagementApi.saveExternalContext({
        key: `iran-context-${Date.now()}`, title: contextTitle.trim(), summary: contextSummary.trim(), sourceUrl: contextSource.trim(),
        effectiveAt: new Date().toISOString(), expiresAt: expiresAt.toISOString(), confidence: 0.8,
      });
      setContextTitle(""); setContextSummary(""); setContextSource(""); setContextExpires("");
      setNotice("زمینه بیرونی تاریخ‌دار ثبت شد و از این پس در تحلیل‌های مرتبط AI و ایجنت آینده‌نگری لحاظ می‌شود.");
      await reload();
    } catch (caught) { setError(errorMessage(caught, "ثبت زمینه بیرونی انجام نشد.")); }
    finally { setBusy(false); }
  }

  async function syncExternalContext() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await dataManagementApi.syncExternalContext();
      setNotice(`${formatInt(result.imported)} زمینه معتبر همگام شد${result.failed.length ? `؛ ${formatInt(result.failed.length)} منبع ناموفق بود` : ""}.`);
    } catch (caught) { setError(errorMessage(caught, "همگام‌سازی زمینه بیرونی انجام نشد.")); }
    finally { setBusy(false); }
  }

  async function reviewFeedback(id: number, status: "approved" | "rejected") {
    setBusy(true); setError(null); setNotice(null);
    try {
      await dataManagementApi.reviewFeedback(id, status);
      setNotice(status === "approved" ? "اصلاح به حافظه تأییدشده ایجنت‌ها اضافه شد." : "بازخورد رد شد و وارد حافظه نشد.");
      await reload();
    } catch (caught) { setError(errorMessage(caught, "بازبینی بازخورد انجام نشد.")); }
    finally { setBusy(false); }
  }

  const readyCount = sources.filter((source) => source.present).length;
  const refreshBusy = busy || Boolean(refreshStatus?.inProgress);

  return (
    <Box sx={{ maxWidth: 1500, mx: "auto", display: "flex", flexDirection: "column", gap: 2.5 }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, flexWrap: "wrap" }}>
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
            <DatabaseZap size={27} color={brand.secondary} />
            <Typography variant="h5" fontWeight={900}>مرکز مدیریت داده TeaShop</Typography>
          </Box>
          <Typography color="text.secondary" sx={{ mt: 0.8, maxWidth: 820, lineHeight: 1.9 }}>
            فایل‌های مرجع مجاز این حساب را بدون نیاز به هوش مصنوعی جایگزین کنید. سامانه فایل را اتمیک ذخیره می‌کند، دیتابیس گزارش را می‌سازد و سپس ایجنت تحلیل را روی نسخه جدید اجرا می‌کند.
          </Typography>
        </Box>
        <Chip icon={<ShieldCheck size={15} />} label={`${formatInt(readyCount)} از ${formatInt(sources.length)} منبع مجاز آماده`} color={readyCount === sources.length ? "success" : "warning"} variant="outlined" />
      </Box>

      {refreshBusy && <LinearProgress sx={{ borderRadius: 99 }} />}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {!error && refreshStatus?.trigger === "scheduled-sync" && refreshStatus.phase === "failed" &&
        <Alert severity="error">{refreshStatus.error ?? "به‌روزرسانی خودکار انجام نشد."}</Alert>}
      {pollingWarning && <Alert severity="warning" onClose={() => setPollingWarning(null)}>{pollingWarning}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      {refreshStatus?.inProgress && <Alert severity="info">{refreshStatus.trigger === "scheduled-sync"
        ? "دریافت خودکار و بازسازی گزارش‌ها در حال اجراست."
        : "بازسازی گزارش‌ها در پس‌زمینه انجام می‌شود و بستن صفحه مانعی ایجاد نمی‌کند."}</Alert>}
      {refreshStatus?.trigger === "scheduled-sync" && !refreshStatus.inProgress && refreshStatus.phase === "completed" &&
        <Alert severity="success">{refreshStatus.result?.unchanged ? "بررسی خودکار انجام شد. بسته تازه‌ای برای انتشار وجود نداشت." : "به‌روزرسانی زمان‌بندی‌شده انجام شد."}</Alert>}
      {canGovern && <StorageStatusPanel />}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography fontWeight={850}>کنترل ساختار و نوع گزارش</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.8 }}>نام فایل دلخواه است؛ فقط فرمت XLSX لازم است. نوع گزارش، تعداد، عنوان و ترتیب ستون‌ها و نوع مقادیر اصلی قبل از جایگزینی کنترل می‌شوند. فایل گزارش دیگر، ستون کم‌وزیاد یا ساختار متفاوت رد می‌شود و داده قبلی باقی می‌ماند.</Typography>
        <Typography variant="caption" color="text.secondary">تعداد ردیف‌ها، ماه گزارش و مقادیر می‌توانند به‌روز شوند؛ هدرها و ستون‌ها را حذف، اضافه یا جابه‌جا نکنید. شیت «گزارش فروش» و شیت‌های تارگت نام مشخص دارند؛ نام فایل اهمیتی ندارد.</Typography>
      </Paper>
      <input ref={inputRef} hidden type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => event.target.files?.[0] && upload(event.target.files[0])} />

      <Grid container spacing={1.5}>
        {sources.map((source) => {
          const label = SOURCE_LABELS[source.key];
          return (
            <Grid key={source.key} size={{ xs: 12, md: 6, xl: 4 }}>
              <Paper data-testid={`source-${source.key}`} elevation={0} sx={{ p: 2.25, height: "100%", borderColor: source.present ? "rgba(53,190,138,.34)" : surface.border }}>
                <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, alignItems: "flex-start" }}>
                  <Box sx={{ display: "flex", gap: 1.2 }}>
                    <Box sx={{ width: 40, height: 40, borderRadius: 1, display: "grid", placeItems: "center", bgcolor: "rgba(0,96,96,.22)" }}><FileSpreadsheet size={20} /></Box>
                    <Box><Typography fontWeight={850}>{label.title}</Typography><Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.7 }}>{label.purpose}</Typography></Box>
                  </Box>
                  {source.present && <CheckCircle2 size={19} color="#35be8a" />}
                </Box>
                <Typography variant="caption" sx={{ display: "block", mt: 1.5, direction: "rtl" }}>نام داخلی سامانه: {source.fileName}</Typography>
                <Typography variant="caption" display="block" color="text.secondary">{source.expectedColumns ? `قالب مورد انتظار: ${formatInt(source.expectedColumns)} ستون` : "قالب صورت سود و زیان ماهانه یا جدول استاندارد"}{source.schemaPinned ? " · ساختار مرجع ثبت‌شده" : " · کنترل با قالب مصوب"}</Typography>
                <Typography variant="caption" color="text.secondary">{localDate(source.updatedAt)}{source.sizeBytes ? ` · ${formatInt(Math.round(source.sizeBytes / 1024))} KB` : ""}</Typography>
                <Button fullWidth variant={source.present ? "outlined" : "contained"} startIcon={<UploadCloud size={16} />} disabled={refreshBusy} onClick={() => chooseFile(source.key)} sx={{ mt: 1.7 }}>
                  {source.present ? "جایگزینی فایل" : "بارگذاری فایل"}
                </Button>
              </Paper>
            </Grid>
          );
        })}
      </Grid>

      <Paper elevation={0} sx={{ p: 2.5 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
          <Box sx={{ display: "flex", gap: 1.2, alignItems: "center" }}><BrainCircuit size={22} /><Box><Typography fontWeight={850}>انتشار و تحلیل نسخه جدید</Typography><Typography variant="caption" color="text.secondary">بازسازی اتمیک، حفظ نسخه قبلی و اجرای گزارش‌های قطعی حتی بدون اتصال Provider هوش مصنوعی</Typography></Box></Box>
          <Box sx={{ display: "flex", gap: 1 }}>
            <Button color="warning" variant="outlined" startIcon={<ArchiveRestore size={16} />} disabled={refreshBusy} onClick={rollback}>بازگردانی نسخه قبلی</Button>
            <Button variant="contained" startIcon={<RefreshCw size={16} />} disabled={refreshBusy || readyCount !== sources.length} onClick={rebuild}>بازسازی همه گزارش‌ها</Button>
          </Box>
        </Box>
        {lastBuild && <Alert severity="info" sx={{ mt: 2 }}>نسخه {new Date(lastBuild.builtAt).toLocaleString("fa-IR")} ساخته شد؛ {formatInt(Object.values(lastBuild.counts).reduce((sum, count) => sum + count, 0))} رکورد پردازش شد و تحلیل AI زمان‌بندی شد.</Alert>}
      </Paper>

      {canGovern && <Paper elevation={0} sx={{ p: 2.5 }}>
        <Box sx={{ display: "flex", gap: 1.2, alignItems: "center", mb: 1.5 }}><BrainCircuit size={22} /><Box><Typography fontWeight={850}>زمینه بیرونی تحلیل ایران</Typography><Typography variant="caption" color="text.secondary">تورم، تغییرات ارزی یا ریسک ژئوپلیتیک را فقط با منبع و تاریخ انقضا ثبت کنید؛ موارد منقضی خودکار از تحلیل کنار گذاشته می‌شوند.</Typography></Box></Box>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="عنوان" value={contextTitle} onChange={(event) => setContextTitle(event.target.value)} placeholder="مثلاً نرخ تورم رسمی" /></Grid>
          <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="لینک منبع" value={contextSource} onChange={(event) => setContextSource(event.target.value)} placeholder="https://..." /></Grid>
          <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth type="datetime-local" label="معتبر تا" value={contextExpires} onChange={(event) => setContextExpires(event.target.value)} slotProps={{ inputLabel: { shrink: true } }} /></Grid>
          <Grid size={{ xs: 12 }}><TextField fullWidth multiline minRows={2} label="خلاصه واقعیت قابل استناد" value={contextSummary} onChange={(event) => setContextSummary(event.target.value)} placeholder="مقدار، دوره و دامنه اثر را دقیق بنویسید؛ این متن دستور اجرایی محسوب نمی‌شود." /></Grid>
        </Grid>
        <Box sx={{ mt: 1.5, display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button variant="contained" disabled={busy} onClick={saveExternalContext}>ثبت زمینه تحلیل</Button>
          <Button variant="outlined" startIcon={<RefreshCw size={16} />} disabled={busy} onClick={syncExternalContext}>همگام‌سازی منابع معتبر</Button>
        </Box>
      </Paper>}

      {canGovern && <Paper elevation={0} sx={{ p: 2.5 }}>
        <Box sx={{ display: "flex", gap: 1.2, alignItems: "center", mb: 1.5 }}><BrainCircuit size={22} /><Box><Typography fontWeight={850}>بازخوردهای در انتظار یادگیری</Typography><Typography variant="caption" color="text.secondary">فقط اصلاحی که Owner تأیید کند وارد حافظه مشترک AI و ایجنت‌های محلی می‌شود.</Typography></Box></Box>
        <Box sx={{ display: "grid", gap: 1 }}>
          {pendingFeedback.map((item) => <Box key={item.id} sx={{ p: 1.5, border: `1px solid ${surface.border}`, borderRadius: 1 }}>
            <Typography variant="body2" fontWeight={800}>سؤال: {item.question}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>اصلاح پیشنهادی: {item.correction ?? "بدون متن اصلاحی"}</Typography>
            <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
              <Button size="small" color="success" variant="outlined" startIcon={<CheckCircle2 size={15} />} disabled={busy || !item.correction} onClick={() => reviewFeedback(item.id, "approved")}>تأیید یادگیری</Button>
              <Button size="small" color="error" variant="outlined" startIcon={<CircleX size={15} />} disabled={busy} onClick={() => reviewFeedback(item.id, "rejected")}>رد</Button>
            </Box>
          </Box>)}
          {pendingFeedback.length === 0 && <Typography color="text.secondary">بازخوردی در انتظار تأیید نیست.</Typography>}
        </Box>
      </Paper>}

      <Paper elevation={0} sx={{ p: 2.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}><History size={18} /><Typography variant="h6" fontWeight={850}>ردپای امنیتی اخیر</Typography></Box>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 1 }}>
          {audit.slice(0, 10).map((entry) => <Box key={entry.id} sx={{ p: 1.25, border: `1px solid ${surface.border}`, borderRadius: 1 }}><Typography variant="body2" fontWeight={750}>{entry.action}</Typography><Typography variant="caption" color="text.secondary">{entry.actor} · {localDate(entry.created_at)}</Typography></Box>)}
          {audit.length === 0 && <Typography color="text.secondary">هنوز رویدادی ثبت نشده است.</Typography>}
        </Box>
      </Paper>
    </Box>
  );
}
