import { useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { Database, BookmarkPlus, ListTodo } from "lucide-react";
import type { AnalyticsPresentation } from "../../types/analytics";
import { workspaceApi, type TraceRequest } from "../../lib/api/workspaceApi";
import KpiSourceDialog from "../common/KpiSourceDialog";
import ManagementRoom from "../management/ManagementRoom";

export default function CalculationActions({ presentation, question, answer }: { presentation?: AnalyticsPresentation; question: string; answer: string }) {
  const [trace, setTrace] = useState<TraceRequest | null>(null); const [mode, setMode] = useState<"kpi" | "action" | null>(null); const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState<string | null>(null); const [error, setError] = useState<string | null>(null);
  const open = (value: "kpi" | "action") => { setMode(value); setTitle(presentation?.title ?? question.slice(0, 100)); setDescription(`${question}\n\n${answer}`); setError(null); };
  const save = async () => {
    setBusy(true); setError(null);
    try { if (mode === "kpi" && presentation) await workspaceApi.save(presentation.id, title); else await workspaceApi.action(title, description); setNotice(mode === "kpi" ? "شاخص به داشبورد شخصی اضافه شد و با داده جدید بازمحاسبه می‌شود." : "اقدام در میزکار داشبورد ثبت شد؛ تغییری در داده انجام نشد."); setMode(null); window.dispatchEvent(new Event("workspace-updated")); }
    catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error ?? "ذخیره انجام نشد؛ دوباره تلاش کنید."); } finally { setBusy(false); }
  };
  return <Box>
    {presentation?.appliedContext && <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>دوره: {presentation.appliedContext.period} · فیلتر: {presentation.appliedContext.filters.join("، ") || "بدون فیلتر اضافه"}</Typography>}
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
      {presentation && <><Button size="small" startIcon={<Database size={14} />} onClick={() => setTrace({ resultId: presentation.id, title: presentation.title })}>نمایش منبع</Button><Button size="small" startIcon={<BookmarkPlus size={14} />} onClick={() => open("kpi")}>ذخیره KPI</Button></>}
      <Button size="small" startIcon={<ListTodo size={14} />} onClick={() => open("action")}>تبدیل به اقدام</Button>
      <ManagementRoom resultId={presentation?.id} />
    </Box>
    {notice && <Alert severity="success" onClose={() => setNotice(null)} sx={{ mt: 1 }}>{notice}</Alert>}
    <KpiSourceDialog request={trace} onClose={() => setTrace(null)} />
    <Dialog open={Boolean(mode)} onClose={() => !busy && setMode(null)} fullWidth maxWidth="sm"><DialogTitle>{mode === "kpi" ? "ذخیره محاسبه روی داشبورد" : "ثبت اقدام مدیریتی"}</DialogTitle><DialogContent><TextField autoFocus fullWidth label="عنوان" value={title} onChange={(event) => setTitle(event.target.value)} inputProps={{ maxLength: 100 }} sx={{ mt: 1 }} />{mode === "action" && <TextField fullWidth multiline minRows={4} label="شرح اقدام" value={description} onChange={(event) => setDescription(event.target.value)} sx={{ mt: 2 }} />}{error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}</DialogContent><DialogActions><Button disabled={busy} onClick={() => setMode(null)}>لغو</Button><Button variant="contained" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? "در حال ذخیره…" : "ذخیره"}</Button></DialogActions></Dialog>
  </Box>;
}
