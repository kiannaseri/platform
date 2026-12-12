import { useEffect, useState } from "react";
import { Alert, Box, Button, Typography } from "@mui/material";
import { workspaceApi } from "../../lib/api/workspaceApi";
import { formatInt } from "../../lib/format";
export default function StorageStatusPanel() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof workspaceApi.storage>> | null>(null); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { void workspaceApi.storage().then(setStatus).catch(() => setNotice("وضعیت ذخیره‌سازی دریافت نشد.")); }, []);
  const backup = async () => { setBusy(true); try { await workspaceApi.backup(); setStatus(await workspaceApi.storage()); setNotice("نسخه پشتیبان با کنترل صحت دیتابیس ساخته شد."); } catch { setNotice("نسخه پشتیبان ساخته نشد؛ فضای ذخیره‌سازی را بررسی کنید."); } finally { setBusy(false); } };
  return <Box sx={{ mb: 2 }}>
    {status?.ephemeral && <Alert severity="warning" sx={{ mb: 1 }}>مسیر فعلی داده موقت است. برای باقی‌ماندن فایل‌ها، گفتگوها و کارهای ایجنت پس از ری‌استارت، دیسک ماندگار را متصل و STORAGE_ROOT را روی مسیر آن تنظیم کنید. بکاپ روی همان فضای موقت هم ماندگار نمی‌شود.</Alert>}
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}><Typography variant="body2">نسخه‌های پشتیبان معتبر: {formatInt(status?.backupCount)}</Typography><Button disabled={busy} onClick={() => void backup()}>{busy ? "در حال ساخت نسخه پشتیبان…" : "ساخت نسخه پشتیبان"}</Button></Box>
    {notice && <Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert>}
  </Box>;
}
