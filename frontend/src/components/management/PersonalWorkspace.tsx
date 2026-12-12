import { useEffect, useState } from "react";
import { Alert, Box, Button, Chip, IconButton, Paper, Typography } from "@mui/material";
import { Trash2 } from "lucide-react";
import { workspaceApi, type SavedCalculation, type ManagerAction } from "../../lib/api/workspaceApi";
import KpiCard from "../common/KpiCard";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import GeneratedAnalysisModal from "../assistant/GeneratedAnalysisModal";
import type { AnalyticsPresentation } from "../../types/analytics";
import ManagementRoom from "./ManagementRoom";

export default function PersonalWorkspace() {
  const [items, setItems] = useState<SavedCalculation[]>([]); const [actions, setActions] = useState<ManagerAction[]>([]); const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AnalyticsPresentation | null>(null);
  const load = () => Promise.all([workspaceApi.saved(), workspaceApi.actions()]).then(([saved, tasks]) => { setItems(saved.items); setActions(tasks); setError(null); }).catch(() => setError("میزکار شخصی بارگذاری نشد."));
  useEffect(() => { void load(); const refresh = () => void load(); window.addEventListener("workspace-updated", refresh); return () => window.removeEventListener("workspace-updated", refresh); }, []);
  return <Box sx={{ mb: 3 }}>
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, flexWrap: "wrap", mb: 1 }}><Typography variant="subtitle1" fontWeight={850}>میزکار من</Typography><ManagementRoom /></Box>
    {error && <Alert severity="warning">{error}</Alert>}
    {!items.length && !actions.length && <Typography variant="body2" color="text.secondary">محاسبات چت را با «ذخیره KPI» و پیشنهادها را با «تبدیل به اقدام» به این قسمت اضافه کنید.</Typography>}
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3,minmax(0,1fr))" }, gap: 1.5 }}>
      {items.map((item) => { const kpi = item.presentation?.widgets.find((widget) => widget.type === "kpi"); const table = item.presentation?.widgets.find((widget) => widget.type === "table"); const value = kpi?.type === "kpi" ? kpi.unit === "rial" ? formatCompactRial(kpi.value) : kpi.unit === "percent" ? formatPercent(kpi.value) : formatInt(kpi.value) : table?.type === "table" ? `${formatInt(table.rows.length)} ردیف نتیجه` : "—"; return <Box key={item.id} sx={{ position: "relative" }}>
        <KpiCard title={item.title} value={value} subtitle={item.status === "error" ? item.error ?? "نیازمند بررسی" : `بروزرسانی: ${new Date(item.updatedAt).toLocaleString("fa-IR")}`} provenance={{ title: item.title, savedId: item.id }} />
        <IconButton size="small" aria-label={`حذف شاخص ${item.title}`} sx={{ position: "absolute", top: 2, left: 2 }} onClick={() => void workspaceApi.remove(item.id).then(load)}><Trash2 size={13} /></IconButton>
        {item.presentation && <Button size="small" onClick={() => setSelected(item.presentation)}>نمایش محاسبه و نمودار</Button>}
      </Box>; })}
    </Box>
    {actions.length > 0 && <Paper variant="outlined" sx={{ p: 2, mt: 2 }}>{actions.map((action) => <Box key={action.id} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1, alignItems: "center" }}><Box><Typography fontWeight={700}>{action.title}</Typography><Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "pre-line" }}>{action.description}</Typography></Box>{action.status === "done" ? <Chip size="small" label="انجام شد" color="success" /> : <Button size="small" onClick={() => void workspaceApi.completeAction(action.id).then(load)}>انجام شد</Button>}</Box>)}</Paper>}
    <GeneratedAnalysisModal open={Boolean(selected)} presentation={selected} onClose={() => setSelected(null)} />
  </Box>;
}
