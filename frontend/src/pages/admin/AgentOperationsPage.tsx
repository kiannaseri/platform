import { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, FormControlLabel, IconButton,
  InputAdornment, MenuItem, Paper, Select, Switch, TextField, Tooltip, Typography,
} from "@mui/material";
import {
  Activity, Bot, BrainCircuit, CircleAlert, CircleCheck, Play, RefreshCw,
  Search, ShieldCheck, Sparkles, WifiOff, History,
} from "lucide-react";
import { agentOperationsApi, type AgentRuntimeStatus, type AgentRuntimeView } from "../../lib/api/agentOperationsApi";
import { brand, semantic, surface } from "../../app/theme/palette";

const statusMeta: Record<AgentRuntimeStatus, { label: string; color: string }> = {
  idle: { label: "آماده شروع", color: semantic.neutral },
  ready: { label: "فعال", color: semantic.positive },
  running: { label: "در حال تحلیل", color: brand.primaryLight },
  error: { label: "نیازمند بررسی", color: semantic.danger },
  disabled: { label: "غیرفعال", color: semantic.neutral },
  unavailable: { label: "منبع ناکافی", color: semantic.neutral },
};

function Metric({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: number; color: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 1.6, minWidth: 150, flex: "1 1 150px", bgcolor: surface.glass, borderColor: surface.border }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Box sx={{ color, display: "grid", placeItems: "center" }}>{icon}</Box>
        <Box><Typography variant="h6" fontWeight={900}>{value.toLocaleString("fa-IR")}</Typography><Typography variant="caption" color="text.secondary">{label}</Typography></Box>
      </Box>
    </Paper>
  );
}

export default function AgentOperationsPage() {
  const [agents, setAgents] = useState<AgentRuntimeView[]>([]);
  const [summary, setSummary] = useState({ total: 0, enabled: 0, running: 0, errors: 0, learned: 0 });
  const [commentTasks, setCommentTasks] = useState<Awaited<ReturnType<typeof agentOperationsApi.list>>["commentTasks"]>([]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [historyAgent, setHistoryAgent] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Awaited<ReturnType<typeof agentOperationsApi.history>>>([]);
  const openHistory = async (id: string) => { try { setJobs(await agentOperationsApi.history(id)); setHistoryAgent(id); } catch { setError("تاریخچه مستقل ایجنت بارگذاری نشد."); } };

  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const result = await agentOperationsApi.list();
      setAgents(result.agents); setSummary(result.summary); setCommentTasks(result.commentTasks); setError(null);
    } catch { setError("خواندن وضعیت ایجنت‌ها ناموفق بود."); }
    finally { if (!quiet) setLoading(false); }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(true), 8000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return agents.filter((agent) => (kind === "all" || agent.kind === kind) && (!needle || [agent.title, agent.id, ...agent.capabilities, ...agent.ownedSections].join(" ").toLowerCase().includes(needle)));
  }, [agents, kind, query]);

  const updateAgent = async (agent: AgentRuntimeView, patch: { enabled?: boolean; autoRun?: boolean }) => {
    setBusy(agent.id); setError(null);
    try {
      const updated = await agentOperationsApi.update(agent.id, patch);
      setAgents((current) => current.map((item) => item.id === updated.id ? updated : item));
      await load(true);
    } catch { setError(`تغییر وضعیت «${agent.title}» انجام نشد.`); }
    finally { setBusy(null); }
  };

  const runAgent = async (agent: AgentRuntimeView) => {
    setBusy(agent.id); setError(null);
    try { await agentOperationsApi.run(agent.id); await load(true); }
    catch { setError(`اجرای «${agent.title}» در صف قرار نگرفت.`); }
    finally { setBusy(null); }
  };

  return (
    <Box sx={{ pb: 5 }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: { xs: "flex-start", md: "center" }, gap: 2, flexWrap: "wrap", mb: 2.5 }}>
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}><BrainCircuit color={brand.primaryLight} /><Typography variant="h5" fontWeight={950}>مرکز عملیات ایجنت‌ها</Typography></Box>
          <Typography color="text.secondary" sx={{ mt: 0.7 }}>فعال‌سازی، اجرای فوری، یادگیری آفلاین و پایش ایجنت‌های تخصصی هر بخش</Typography>
        </Box>
        <Button variant="outlined" startIcon={<RefreshCw size={17} />} onClick={() => void load()} disabled={loading}>بازخوانی وضعیت</Button>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box sx={{ display: "flex", gap: 1.2, flexWrap: "wrap", mb: 2.5 }}>
        <Metric icon={<Bot size={20} />} label="کل ایجنت‌ها" value={summary.total} color={brand.primaryLight} />
        <Metric icon={<CircleCheck size={20} />} label="فعال" value={summary.enabled} color={semantic.positive} />
        <Metric icon={<Activity size={20} />} label="در حال تحلیل" value={summary.running} color={brand.primaryLight} />
        <Metric icon={<CircleAlert size={20} />} label="خطا" value={summary.errors} color={semantic.danger} />
        <Metric icon={<Sparkles size={20} />} label="پاسخ آموخته" value={summary.learned} color={semantic.warning} />
      </Box>

      <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: surface.glass, borderColor: surface.border }}>
        <Box sx={{ display: "flex", gap: 1.2, flexWrap: "wrap" }}>
          <TextField size="small" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جست‌وجوی نام، قابلیت یا صفحه…" sx={{ minWidth: 0, flex: { xs: "1 1 100%", sm: "1 1 270px" } }} InputProps={{ startAdornment: <InputAdornment position="start"><Search size={17} /></InputAdornment> }} />
          <Select size="small" value={kind} onChange={(event) => setKind(event.target.value)} sx={{ width: { xs: "100%", sm: "auto" }, minWidth: { sm: 170 } }}><MenuItem value="all">همه ایجنت‌ها</MenuItem><MenuItem value="domain">تخصصی بخش‌ها</MenuItem><MenuItem value="advisory">تحلیل و مشاوره</MenuItem></Select>
        </Box>
      </Paper>

      {loading ? <Box sx={{ minHeight: 220, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "repeat(2,minmax(0,1fr))" }, gap: 1.4 }}>
          {filtered.map((agent) => {
            const meta = statusMeta[agent.status]; const isBusy = busy === agent.id;
            return (
              <Paper key={agent.id} variant="outlined" sx={{ p: 1.8, bgcolor: surface.glass, borderColor: agent.status === "error" ? semantic.danger : agent.status === "running" ? brand.primaryLight : surface.border, opacity: agent.enabled ? 1 : 0.66 }}>
                <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5, alignItems: "flex-start" }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.8, flexWrap: "wrap" }}>
                      <Box sx={{ width: 9, height: 9, borderRadius: "50%", bgcolor: meta.color, boxShadow: agent.status === "running" ? `0 0 12px ${meta.color}` : "none" }} />
                      <Typography fontWeight={900}>{agent.title}</Typography>
                      <Chip size="small" variant="outlined" label={agent.kind === "domain" ? "تخصصی" : "مشاور"} />
                      {agent.offlineCapable && <Tooltip title="قابل استفاده بدون مدل زبانی"><WifiOff size={15} color={semantic.positive} /></Tooltip>}
                    </Box>
                    <Typography variant="caption" color="text.secondary" sx={{ direction: "ltr", display: "block", mt: 0.35 }}>{agent.id}</Typography>
                  </Box>
                  <Chip size="small" label={meta.label} sx={{ color: meta.color, border: `1px solid ${meta.color}55`, bgcolor: `${meta.color}12` }} />
                </Box>
                <Box sx={{ display: "flex", gap: 0.6, flexWrap: "wrap", mt: 1.3 }}>
                  {agent.ownedSections.map((section) => <Chip key={section} size="small" label={`صفحه: ${section}`} sx={{ bgcolor: surface.glassHover }} />)}
                  {agent.capabilities.slice(0, 4).map((capability) => <Chip key={capability} size="small" variant="outlined" label={capability} />)}
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.2, minHeight: 23 }}>{agent.lastMessage ?? "هنوز اجرای ثبت‌شده‌ای ندارد."}</Typography>
                <Box sx={{ mt: 1.2, display: "flex", gap: 1.4, flexWrap: "wrap" }}>
                  <Typography variant="caption">اجرا: <b>{agent.runCount.toLocaleString("fa-IR")}</b></Typography>
                  <Typography variant="caption">آموخته: <b>{agent.learnedCount.toLocaleString("fa-IR")}</b></Typography>
                  <Typography variant="caption">خطا: <b>{agent.errorCount.toLocaleString("fa-IR")}</b></Typography>
                  {agent.lastRunAt && <Typography variant="caption" color="text.secondary">آخرین اجرا: {new Date(agent.lastRunAt).toLocaleString("fa-IR")}</Typography>}
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, mt: 1.3, pt: 1.1, borderTop: `1px solid ${surface.border}` }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <FormControlLabel sx={{ m: 0 }} control={<Switch size="small" checked={agent.enabled} disabled={isBusy} onChange={(event) => void updateAgent(agent, { enabled: event.target.checked })} />} label={<Typography variant="caption">فعال</Typography>} />
                    <FormControlLabel sx={{ m: 0 }} control={<Switch size="small" checked={agent.autoRun} disabled={isBusy || !agent.enabled} onChange={(event) => void updateAgent(agent, { autoRun: event.target.checked })} />} label={<Typography variant="caption">اجرای خودکار</Typography>} />
                  </Box>
                  <Tooltip title="اجرای فوری تحلیل روی آخرین داده"><span><IconButton color="primary" disabled={isBusy || !agent.enabled} onClick={() => void runAgent(agent)}>{isBusy ? <CircularProgress size={18} /> : <Play size={18} />}</IconButton></span></Tooltip>
                  <Tooltip title="تاریخچه اجرای مستقل"><IconButton aria-label={`تاریخچه ${agent.title}`} onClick={() => void openHistory(agent.id)}><History size={17} /></IconButton></Tooltip>
                </Box>
              </Paper>
            );
          })}
        </Box>
      )}

      {historyAgent && <Paper variant="outlined" sx={{ p: 2, mt: 2 }}><Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}><Typography fontWeight={850}>تاریخچه مستقل {agents.find((agent) => agent.id === historyAgent)?.title}</Typography><Button onClick={() => setHistoryAgent(null)}>بستن</Button></Box>{jobs.length ? jobs.map((job) => <Box key={job.id} sx={{ py: 1, borderBottom: `1px solid ${surface.border}` }}><Chip size="small" label={job.status} /><Typography variant="caption" sx={{ ml: 1 }}>نسخه: {job.dataVersion} · تلاش: {job.attempts.toLocaleString("fa-IR")}</Typography><Typography variant="body2" color={job.error ? "error" : "text.secondary"}>{job.error ?? (job.status === "completed" ? "خروجی مستقل ثبت شد" : "در صف پردازش")}</Typography>{job.output && <Box component="details" sx={{ mt: 1 }}><Box component="summary" sx={{ cursor: "pointer" }}>مشاهده خروجی ثبت‌شده</Box><Typography component="pre" variant="caption" sx={{ maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", direction: "ltr" }}>{JSON.stringify(JSON.parse(job.output), null, 2)}</Typography></Box>}</Box>) : <Typography variant="body2">هنوز اجرای مستقلی ثبت نشده است.</Typography>}</Paper>}
      <Paper variant="outlined" sx={{ mt: 2.5, p: 1.8, bgcolor: surface.glass, borderColor: surface.border }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.2 }}><ShieldCheck size={19} color={brand.primaryLight} /><Typography fontWeight={900}>پردازش فوری کامنت‌ها</Typography><Chip size="small" label={`${commentTasks.length.toLocaleString("fa-IR")} رویداد اخیر`} /></Box>
        {commentTasks.length === 0 ? <Typography variant="body2" color="text.secondary">هنوز کامنتی برای اقدام ایجنت‌ها ثبت نشده است.</Typography> : commentTasks.slice(0, 8).map((task) => (
          <Box key={task.id} sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "170px 140px 1fr auto" }, gap: 1, py: 1, borderTop: `1px solid ${surface.border}` }}>
            <Typography variant="caption" fontWeight={800}>{agents.find((agent) => agent.id === task.agentId)?.title ?? task.agentId}</Typography>
            <Chip size="small" label={task.status === "completed" ? "پاسخ داده شد" : task.status === "running" ? "در حال بررسی" : "ناموفق"} color={task.status === "failed" ? "error" : task.status === "completed" ? "success" : "primary"} variant="outlined" sx={{ justifySelf: "start" }} />
            <Typography variant="caption" color="text.secondary" noWrap>{task.reply ?? `${task.targetType}: ${task.targetId}`}</Typography>
            <Typography variant="caption" color="text.secondary">{new Date(task.createdAt).toLocaleString("fa-IR")}</Typography>
          </Box>
        ))}
      </Paper>
    </Box>
  );
}
