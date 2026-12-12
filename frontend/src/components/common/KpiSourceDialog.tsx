import { useEffect, useState } from "react";
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { workspaceApi, type KpiTrace, type TraceRequest } from "../../lib/api/workspaceApi";
import { formatInt } from "../../lib/format";
import { surface } from "../../app/theme/palette";

const labels: Record<string, string> = { record_id: "شناسه رکورد", sourceRow: "ردیف Excel", file: "فایل", sheet: "شیت", invoice_no: "فاکتور", invoice_date_jalali: "تاریخ", customer_name: "مشتری", product_name: "محصول", product_group: "گروه کالا", net_amount: "خالص فروش", qty: "مقدار", net_profit: "سود ویژه", center: "مرکز", employee: "کارمند", amount_unpaid: "مانده", item: "عنوان", amount_rial: "مبلغ", year_jalali: "سال", month_num: "ماه" };
export default function KpiSourceDialog({ request, onClose }: { request: TraceRequest | null; onClose: () => void }) {
  const [trace, setTrace] = useState<KpiTrace | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false); const [offset, setOffset] = useState(0);
  useEffect(() => { setOffset(0); }, [request]);
  useEffect(() => {
    if (!request) return;
    let active = true; setLoading(true); setError(null);
    workspaceApi.provenance({ ...request, offset }).then((data) => { if (active) setTrace(data); }).catch((err) => { if (active) setError((err as { response?: { data?: { error?: string } } }).response?.data?.error ?? "جزئیات منبع پیدا نشد؛ دسترسی و نسخه داده را بررسی کنید."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, offset]);
  return <Dialog open={Boolean(request)} onClose={onClose} fullWidth maxWidth="xl" slotProps={{ paper: { sx: { bgcolor: surface.glassStrong, maxHeight: "90vh" } } }}>
    <DialogTitle>منبع و روش محاسبه · {request?.title ?? trace?.title}</DialogTitle>
    <DialogContent dividers>
      {loading ? <CircularProgress size={26} /> : error ? <Alert severity="error">{error}</Alert> : trace && <>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2 }}><Chip label={`دوره: ${trace.period}`} /><Chip variant="outlined" label={`نسخه داده: ${trace.dataVersion ?? "نامشخص"}`} /></Box>
        {trace.formula.map((formula) => <Typography key={formula} sx={{ direction: "ltr", textAlign: "right", overflowWrap: "anywhere", mb: 1 }}>{formula}</Typography>)}
        <Typography variant="body2" sx={{ mb: 2 }}>فیلترها: {trace.filters.join("، ") || "بدون فیلتر اضافه"}</Typography>
        {trace.sources.map((source) => {
          const columns = [...new Set(source.rows.flatMap((row) => Object.keys(row)))];
          return <Box key={source.table} sx={{ mb: 3 }}>
            <Typography fontWeight={800}>{source.file} — {source.sheet || "نام دقیق شیت در ردیف‌های زیر"}</Typography>
            <Typography variant="caption">{formatInt(source.count)} رکورد منبع؛ نمایش از ردیف {formatInt(offset + 1)}</Typography>
            <Box sx={{ overflowX: "auto", maxHeight: 320, mt: 1 }}><Table size="small" stickyHeader><TableHead><TableRow>{columns.map((column) => <TableCell key={column} sx={{ whiteSpace: "nowrap" }}>{labels[column] ?? column}</TableCell>)}</TableRow></TableHead><TableBody>{source.rows.map((row, index) => <TableRow key={String(row.record_id ?? index)}>{columns.map((column) => <TableCell key={column} sx={{ whiteSpace: "nowrap" }}>{typeof row[column] === "number" ? formatInt(row[column]) : String(row[column] ?? "—")}</TableCell>)}</TableRow>)}</TableBody></Table></Box>
          </Box>;
        })}
        {trace.caveats.map((caveat) => <Typography key={caveat} variant="caption" display="block" color="text.secondary" sx={{ mb: 0.5 }}>{caveat}</Typography>)}
      </>}
    </DialogContent>
    <DialogActions><Button disabled={loading || offset === 0} onClick={() => setOffset((value) => Math.max(0, value - 50))}>قبلی</Button><Button disabled={loading || !trace?.sources.some((source) => offset + 50 < source.count)} onClick={() => setOffset((value) => value + 50)}>۵۰ رکورد بعد</Button><Button onClick={onClose}>بستن</Button></DialogActions>
  </Dialog>;
}
