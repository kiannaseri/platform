import { useState } from "react";
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, MenuItem, Paper, Tab, Tabs, TextField, Typography } from "@mui/material";
import { useAuthStore } from "../../app/store/authStore";
import { managementIntelligenceApi as api, type ManagementAdvice, type ManagementDecision, type ManagementMemory, type MeetingBrief, type ManagementProposal } from "../../lib/api/managementIntelligenceApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import type { AnalyticsPresentation } from "../../types/analytics";
import GeneratedAnalysisModal from "../assistant/GeneratedAnalysisModal";

const value = (n: number | null, unit: string) => n == null ? "—" : unit === "percent" ? formatPercent(n) : unit === "rial" ? formatCompactRial(n) : formatInt(n);
const statusLabel = { pending: "در انتظار تأیید", approved: "تأییدشده", rejected: "ردشده", revoked: "لغو اعتبار" };
const date = (text: string) => new Date(text).toLocaleString("fa-IR");
const errorText = (error: unknown) => (error as { response?: { data?: { error?: string } } }).response?.data?.error ?? "عملیات انجام نشد؛ اتصال و نسخه داده را بررسی کنید.";

export default function ManagementRoom({ resultId }: { resultId?: string }) {
  const owner = useAuthStore((state) => state.user?.role === "owner");
  const [open, setOpen] = useState(false), [tab, setTab] = useState(0), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const [brief, setBrief] = useState<MeetingBrief | null>(null), [advice, setAdvice] = useState<ManagementAdvice | null>(null);
  const [memories, setMemories] = useState<ManagementMemory[]>([]), [decisions, setDecisions] = useState<ManagementDecision[]>([]);
  const [selected, setSelected] = useState<AnalyticsPresentation | null>(null);
  const [kind, setKind] = useState<ManagementMemory["kind"]>("preference"), [title, setTitle] = useState(""), [content, setContent] = useState("");
  const [audience, setAudience] = useState<"owner" | "all">("owner");
  const [draft, setDraft] = useState<{ proposal: ManagementProposal; title: string; rationale: string; ownerLabel: string; target: string; dueAt: string; direction: "at-least" | "at-most" } | null>(null);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); setNotice(null); try { await work(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); } };
  const load = async () => {
    const [memoryRows, decisionRows] = await Promise.all([api.memory(), api.decisions()]);
    setMemories(memoryRows); setDecisions(decisionRows);
    if (resultId) setAdvice(await api.advice(resultId));
  };
  const enter = () => { setOpen(true); setTab(0); setBrief(null); setAdvice(null); setDraft(null); void run(load); };
  const generate = () => void run(async () => { setBrief(null); const report = await api.briefing(); setBrief(report); setAdvice(report.advice); });
  const download = () => { if (!brief) return; const url = URL.createObjectURL(new Blob(["\uFEFF", brief.markdown], { type: "text/markdown;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "TeaShop-meeting-brief.md"; anchor.click(); URL.revokeObjectURL(url); };
  const propose = () => void run(async () => { await api.propose({ kind, title, content, audience, resultId }); setMemories(await api.memory()); setTitle(""); setContent(""); setNotice("پیشنهاد ثبت شد؛ تا تأیید Owner وارد تحلیل نمی‌شود."); });
  const review = (id: string, status: "approved" | "rejected" | "revoked") => void run(async () => { await api.review(id, status); setMemories(await api.memory()); setNotice("وضعیت حافظه ثبت شد؛ متن آن منبع عددی محسوب نمی‌شود."); });
  const confirmDecision = () => void run(async () => {
    if (!draft) return;
    await api.confirmDecision({ resultId: draft.proposal.presentationId, title: draft.title, rationale: draft.rationale, ownerLabel: draft.ownerLabel, target: Number(draft.target), dueAt: draft.dueAt, direction: draft.direction, successMetricId: draft.proposal.metricId });
    setDecisions(await api.decisions()); setDraft(null); setNotice("تصمیم با تأیید شما ثبت شد. معیار آن با داده جدید بازمحاسبه می‌شود؛ تغییری در فایل اکسل ایجاد نشد.");
  });
  return <>
    <Button size="small" variant={resultId ? "text" : "outlined"} onClick={enter}>{resultId ? "تحلیل تا اقدام و حافظه" : "اتاق مدیریت و جلسه"}</Button>
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="lg" aria-labelledby="management-room-title" slotProps={{ paper: { sx: { bgcolor: (theme) => theme.palette.mode === "dark" ? "#071312" : "#ffffff", backgroundImage: "none", backdropFilter: "none" } } }}>
      <DialogTitle id="management-room-title">اتاق مدیریت و جلسه</DialogTitle>
      <DialogContent dividers>
        <Alert severity="info" sx={{ mb: 2 }}>واقعیت محاسبه‌شده، برداشت تحلیلی و فرضیه جدا هستند. حافظه حتی پس از تأیید، جایگزین محاسبه از داده تازه نیست. اقدام پیشنهادی خودکار اجرا نمی‌شود.</Alert>
        <Tabs value={tab} onChange={(_, next: number) => setTab(next)} variant="scrollable" aria-label="بخش‌های اتاق مدیریت"><Tab label="گزارش جلسه و اقدام" /><Tab label="حافظه معتبر" /><Tab label="پیگیری تصمیم‌ها" /></Tabs>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}{notice && <Alert severity="success" sx={{ mt: 2 }}>{notice}</Alert>}
        {busy && <Typography role="status" sx={{ mt: 1 }}>در حال بررسی داده فعال…</Typography>}
        {tab === 0 && <Box sx={{ display: "grid", gap: 2, mt: 2 }}>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}><Button variant="contained" disabled={busy} onClick={generate}>تهیه گزارش جلسه از داده فعال</Button>{brief && <Button onClick={download}>دریافت گزارش جلسه</Button>}</Box>
          {advice && <>
            <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>نسخه داده: {advice.dataVersion} · تهیه‌شده: {date(advice.generatedAt)}</Typography>
            <Typography variant="h6">واقعیت‌های محاسبه‌شده</Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,minmax(0,1fr))" }, gap: 1 }}>{advice.facts.map((fact) => <Paper key={fact.id} variant="outlined" sx={{ p: 1.5, minWidth: 0 }}>
              <Typography fontWeight={800}>{fact.label}: {value(fact.value, fact.unit)}</Typography><Typography variant="caption">دوره: {fact.period} · فیلتر: {fact.filters.join("، ") || "مطابق منبع"}</Typography>
              <Box component="details" sx={{ mt: 1, fontSize: ".85rem", overflowWrap: "anywhere" }}><summary>نمایش منبع و فرمول</summary>{fact.sources.map((source, index) => <Typography key={index} variant="caption" component="p">{source.source} · {source.formula} · {source.asOf}</Typography>)}</Box>
            </Paper>)}</Box>
            {!!brief?.presentations.length && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>{brief.presentations.map((p) => <Button key={p.id} variant="outlined" onClick={() => setSelected(p)}>نمودار و جزئیات: {p.title}</Button>)}</Box>}
            <Typography variant="h6">برداشت تحلیلی</Typography>{advice.interpretations.length ? advice.interpretations.map((item, index) => <Typography key={index}>{item.text}</Typography>) : <Typography color="text.secondary">برای این نتیجه برداشت مستقلی اثبات نشده است؛ شواهد بالا را بررسی کنید.</Typography>}
            <Typography variant="h6">فرضیه‌ها — اثبات‌نشده</Typography>{advice.hypotheses.map((item, index) => <Alert severity="warning" key={index}>{item.text}<br />آزمون پیشنهادی: {item.test}</Alert>)}
            <Typography variant="h6">مسائل باز و اطلاعات ناکافی</Typography>{advice.missingEvidence.map((item, index) => <Typography key={index}>• {item}</Typography>)}
            <Typography variant="h6">زمینه بیرونی — مستقل از داده داخلی</Typography>{!advice.externalContext.length && <Typography>زمینه تازه معتبر موجود نیست؛ واقعیت روز یا اثر تورم فرض نشده است.</Typography>}{advice.externalContext.map((item) => <Paper key={item.key} variant="outlined" sx={{ p: 1.5 }}><Typography fontWeight={800}>{item.title}</Typography><Typography>{item.summary}</Typography><Typography variant="caption" display="block">تاریخ اثر: {date(item.effectiveAt)} · معتبر تا: {date(item.expiresAt)} · اعتبار منبع: {formatPercent(item.confidence * 100)}</Typography><Button component="a" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">منبع بیرونی</Button></Paper>)}
            <Typography variant="h6">اقدامات پیشنهادی — اجرا نشده</Typography>{advice.actions.map((item, index) => <Paper key={index} variant="outlined" sx={{ p: 1.5 }}><Typography fontWeight={800}>{item.title}</Typography><Typography>{item.rationale}</Typography><Typography variant="body2">مسئول پیشنهادی: {item.ownerRole} · معیار: {item.successMetric}</Typography>{owner && <Button disabled={busy} onClick={() => setDraft({ proposal: item, title: item.title, rationale: item.rationale, ownerLabel: item.ownerRole, target: "", dueAt: "", direction: "at-least" })}>تعریف هدف و تأیید تصمیم</Button>}</Paper>)}
            {draft && <Paper variant="outlined" sx={{ p: 2, display: "grid", gap: 1.5 }}>
              <Typography fontWeight={850}>تأیید تصمیم توسط Owner</Typography>
              <TextField label="عنوان تصمیم" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              <TextField label="مسئول اقدام" value={draft.ownerLabel} onChange={(e) => setDraft({ ...draft, ownerLabel: e.target.value })} />
              <TextField label="دلیل تصمیم" multiline value={draft.rationale} onChange={(e) => setDraft({ ...draft, rationale: e.target.value })} />
              <TextField select label="جهت هدف" value={draft.direction} onChange={(e) => setDraft({ ...draft, direction: e.target.value as "at-least" | "at-most" })}><MenuItem value="at-least">حداقل</MenuItem><MenuItem value="at-most">حداکثر</MenuItem></TextField>
              <TextField type="number" label="مقدار هدف با واحد همان شاخص" value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} />
              <TextField type="date" label="مهلت اقدام" slotProps={{ inputLabel: { shrink: true } }} value={draft.dueAt} onChange={(e) => setDraft({ ...draft, dueAt: e.target.value })} />
              <Alert severity="info">ثبت تصمیم، مقایسه با واقعیت را فعال می‌کند؛ انتساب اثر علّی یا تغییر خودکار داده انجام نمی‌شود.</Alert>
              <Button variant="contained" disabled={busy || !draft.target.trim() || !Number.isFinite(Number(draft.target)) || !draft.dueAt || !draft.ownerLabel.trim()} onClick={confirmDecision}>تأیید و ثبت تصمیم</Button><Button onClick={() => setDraft(null)}>لغو تصمیم</Button>
            </Paper>}
            <Box component="details"><summary>محدودیت‌ها و روش تحلیل</summary>{advice.caveats.map((item, index) => <Typography key={index} variant="body2">• {item}</Typography>)}</Box>
          </>}
        </Box>}
        {tab === 1 && <Box sx={{ mt: 2, display: "grid", gap: 1.5 }}>
          <Typography>فقط ترجیحات، تجربه‌های تأییدشده و روش‌های قابل بازاجرا یاد گرفته می‌شوند؛ پاسخ مدل خودبه‌خود حقیقت نیست.</Typography>
          <TextField select label="نوع حافظه" value={kind} onChange={(e) => setKind(e.target.value as ManagementMemory["kind"])}><MenuItem value="preference">ترجیح مدیریتی</MenuItem><MenuItem value="experience">تجربه پیشنهادی</MenuItem>{resultId && <MenuItem value="method">روش محاسبه همین نتیجه</MenuItem>}</TextField>
          <TextField label="عنوان حافظه" value={title} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
          <TextField label="متن ترجیح یا تجربه" multiline minRows={2} value={content} onChange={(e) => setContent(e.target.value)} slotProps={{ htmlInput: { maxLength: 3000 } }} />
          <TextField select label="دامنه مشاهده حافظه" value={audience} onChange={(e) => setAudience(e.target.value as "owner" | "all")}><MenuItem value="owner">فقط Owner</MenuItem><MenuItem value="all">همه نقش‌های مجاز؛ بدون اطلاعات محدود</MenuItem></TextField>
          <Button disabled={busy || !title.trim() || !content.trim()} variant="outlined" onClick={propose}>ثبت پیشنهاد حافظه</Button>
          <Divider />{!memories.length && <Typography>حافظه‌ای ثبت نشده است.</Typography>}{memories.map((item) => <Paper key={item.id} variant="outlined" sx={{ p: 1.5 }}><Chip size="small" label={statusLabel[item.status]} color={item.status === "approved" ? "success" : "default"} /><Typography fontWeight={850} sx={{ mt: 1 }}>{item.title}</Typography><Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{item.content}</Typography><Typography variant="caption">ثبت‌کننده: {item.submittedBy} · تأییدکننده: {item.reviewedBy ?? "—"} · {date(item.updatedAt)}</Typography><Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>{owner && item.status === "pending" && <><Button disabled={busy} onClick={() => review(item.id, "approved")}>تأیید حافظه</Button><Button color="error" disabled={busy} onClick={() => review(item.id, "rejected")}>رد حافظه</Button></>}{owner && item.status === "approved" && <Button color="warning" disabled={busy} onClick={() => review(item.id, "revoked")}>لغو اعتبار حافظه</Button>}{item.kind === "method" && item.status === "approved" && <Button disabled={busy} onClick={() => void run(async () => setSelected(await api.replay(item.id)))}>محاسبه مجدد با داده فعال</Button>}</Box></Paper>)}
        </Box>}
        {tab === 2 && <Box sx={{ mt: 2, display: "grid", gap: 1.5 }}>
          <Alert severity="info">عدد مبنا حفظ می‌شود و واقعیت فعلی پس از هر آپدیت دوباره محاسبه می‌شود. رسیدن به هدف، به‌تنهایی اثبات اثر تصمیم نیست.</Alert>
          <Button disabled={busy} onClick={() => void run(load)}>بازسنجی با داده فعال</Button>
          {!decisions.length && <Typography>{owner ? "تصمیمی ثبت نشده؛ از پیشنهادهای بخش گزارش، هدف، مسئول و مهلت تعیین کنید." : "ثبت و مدیریت تصمیم‌های تأییدشده فقط برای Owner مجاز است."}</Typography>}
          {decisions.map((item) => <Paper key={item.id} variant="outlined" sx={{ p: 2 }}><Typography fontWeight={850}>{item.title}</Typography><Typography>{item.rationale}</Typography><Typography>مسئول: {item.ownerLabel} · مهلت: {date(item.dueAt)}</Typography><Typography sx={{ mt: 1 }}>مبنا: {value(item.baseline, item.unit)} · واقعیت فعلی: {value(item.actual, item.unit)} · تغییر: {value(item.delta, item.unit)} · هدف ({item.direction === "at-least" ? "حداقل" : "حداکثر"}): {value(item.target, item.unit)}</Typography><Chip sx={{ mt: 1 }} label={item.targetMet == null ? "نیازمند بررسی" : item.targetMet ? "معیار فعلی به هدف رسیده" : "معیار فعلی به هدف نرسیده"} color={item.targetMet ? "success" : "default"} /><Typography variant="caption" display="block" sx={{ overflowWrap: "anywhere" }}>نسخه: {item.dataVersion}</Typography>{item.error && <Alert severity="warning">{item.error}</Alert>}</Paper>)}
        </Box>}
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>بستن اتاق مدیریت</Button></DialogActions>
    </Dialog>
    <GeneratedAnalysisModal open={Boolean(selected)} presentation={selected} onClose={() => setSelected(null)} />
  </>;
}
