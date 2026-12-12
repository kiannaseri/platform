import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions,
  DialogContent, DialogTitle, Divider, FormControlLabel, LinearProgress, MenuItem, Paper, Stack, Switch, TextField, Typography,
} from "@mui/material";
import { ChevronDown, Plus, RefreshCw, Shield, UserRound } from "lucide-react";
import { apiClient } from "../../lib/api/client";
import type { AuthUser } from "../../app/store/authStore";

type Role = Exclude<AuthUser["role"], "owner">;
interface Account extends AuthUser {
  active: boolean;
  chatEnabled: boolean;
  chatSections: string[] | null;
  agentIds: string[] | null;
  monthlyTokens: number | null;
  usedTokens: number;
}
interface Agent { id: string; title: string; allowedForNonOwner: boolean; usedTokens: number }
interface Control {
  period: string;
  accounts: Account[];
  agents: Agent[];
  sections: { id: string; label: string }[];
  permissions: string[];
  defaultMonthlyTokens: number;
  ai: { learningEnabled: boolean; systemMonthlyTokens: number; systemUsedTokens: number; agentLimits: Record<string, number> };
}
interface Draft {
  username: string; displayName: string; role: Role; password: string; active: boolean;
  chatEnabled: boolean; chatSections: string[] | null; agentIds: string[] | null;
  permissions: string[]; monthlyTokens: string;
}
const permissionLabels: Record<string, string> = {
  "dashboard:read": "مشاهدهٔ داشبورد و گزارش‌ها", "comments:write": "ثبت و حذف کامنت خود",
  "data:read": "مشاهدهٔ وضعیت و منابع داده", "data:write": "بارگذاری و به‌روزرسانی داده",
  "data:rollback": "بازگردانی نسخهٔ داده", "audit:read": "مشاهدهٔ تاریخچهٔ عملیات",
};
const roles = { owner: "Owner", admin: "Admin", development: "Development" };
const format = new Intl.NumberFormat("fa-IR").format;
const limitValue = (value: string) => {
  const ascii = value.trim().replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  return /^\d+$/.test(ascii) && Number(ascii) <= 100_000_000 ? Number(ascii) : null;
};
function issue(error: unknown) {
  return (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "ارتباط با بخش مدیریت برقرار نشد.";
}
const toggle = (items: string[], id: string) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id];

export default function UserAccessPage() {
  const [control, setControl] = useState<Control | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  const [learning, setLearning] = useState(true);
  const [systemLimit, setSystemLimit] = useState("");
  const [agentLimits, setAgentLimits] = useState<Record<string, string>>({});
  const [selectedAgent, setSelectedAgent] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get<Control>("/users");
      setControl(data);
      setLearning(data.ai.learningEnabled);
      setSystemLimit(String(data.ai.systemMonthlyTokens));
      setAgentLimits(Object.fromEntries(Object.entries(data.ai.agentLimits).map(([id, limit]) => [id, String(limit)])));
      setSelectedAgent((current) => current || data.agents[0]?.id || "");
      setError("");
    } catch (failure) { setError(issue(failure)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = (account?: Account) => {
    if (!control) return;
    setEditing(account?.username ?? null);
    setDialogError("");
    setDraft({
      username: account?.username ?? "", displayName: account?.displayName ?? "",
      role: account?.role === "development" ? "development" : "admin",
      active: account?.active ?? true, password: "", chatEnabled: account?.chatEnabled ?? true,
      permissions: account ? account.permissions.filter((permission) => permission !== "assistant:use") : [...control.permissions],
      chatSections: account?.chatSections ?? null, agentIds: account?.agentIds ?? null,
      monthlyTokens: String(account?.monthlyTokens ?? control.defaultMonthlyTokens),
    });
  };
  const saveAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const monthlyTokens = limitValue(draft.monthlyTokens);
    if (monthlyTokens === null) return setDialogError("سقف ماهانه باید یک عدد صحیح از صفر تا صد میلیون باشد.");
    setBusy(true);
    setDialogError("");
    try {
      const body = { ...draft, monthlyTokens, password: draft.password || undefined };
      if (editing) await apiClient.put(`/users/${encodeURIComponent(editing)}`, body);
      else await apiClient.post("/users", body);
      setDraft(null);
      setNotice(editing ? "دسترسی‌های حساب ذخیره شد." : "حساب جدید ساخته شد.");
      await load();
    } catch (failure) { setDialogError(issue(failure)); }
    finally { setBusy(false); }
  };
  const saveAi = async (event: FormEvent) => {
    event.preventDefault();
    const monthly = limitValue(systemLimit);
    const entries = Object.entries(agentLimits).filter(([, value]) => value.trim()).map(([id, value]) => [id, limitValue(value)] as const);
    if (monthly === null || entries.some(([, value]) => value === null)) return setError("سقف‌ها باید عدد صحیح از صفر تا صد میلیون باشند.");
    setBusy(true);
    setError("");
    try {
      await apiClient.put("/users/ai-settings", { learningEnabled: learning, systemMonthlyTokens: monthly, agentLimits: Object.fromEntries(entries) });
      setNotice("تنظیمات ایجنت‌ها و سهمیهٔ سیستم ذخیره شد.");
      await load();
    } catch (failure) { setError(issue(failure)); }
    finally { setBusy(false); }
  };

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1180, mx: "auto", minWidth: 0 }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: "column", sm: "row" }} gap={2} justifyContent="space-between" alignItems={{ sm: "center" }}>
          <Box>
            <Stack direction="row" gap={1} alignItems="center"><Shield size={22} /><Typography variant="h5" component="h1">مدیریت کاربران و هوش مصنوعی</Typography></Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>حساب‌ها، دسترسی گزارش‌ها، دامنهٔ پاسخ چت و سهمیهٔ ماهانه را مدیریت کنید.</Typography>
          </Box>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button disabled={busy} startIcon={<RefreshCw size={16} />} onClick={() => void load()}>به‌روزرسانی مصرف</Button>
            <Button variant="contained" disabled={!control || busy} startIcon={<Plus size={18} />} onClick={() => start()}>کاربر جدید</Button>
          </Stack>
        </Stack>
      </Paper>
      {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}
      {!control && !error && <LinearProgress />}
      {control && (
        <>
          <Typography variant="h6" component="h2">حساب‌ها <Chip size="small" label={format(control.accounts.length)} /></Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))", lg: "repeat(3,minmax(0,1fr))" }, gap: 1.5 }}>
            {control.accounts.map((account) => (
              <Paper key={account.username} variant="outlined" sx={{ p: 2, minWidth: 0 }}>
                <Stack spacing={1.4}>
                  <Stack direction="row" gap={1} alignItems="center">
                    <UserRound size={20} /><Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                      <Typography variant="subtitle1">{account.displayName}</Typography><Typography variant="caption" dir="ltr">{account.username} · {roles[account.role]}</Typography>
                    </Box>
                    <Chip size="small" color={account.active ? "success" : "default"} label={account.active ? "فعال" : "غیرفعال"} />
                  </Stack>
                  <Divider />
                  <Typography variant="body2">مصرف ماه <strong>{format(account.usedTokens)}</strong> {account.monthlyTokens !== null ? `از ${format(account.monthlyTokens)} توکن` : "توکن · دسترسی کامل و بدون سقف داخلی"}</Typography>
                  {account.monthlyTokens !== null && <LinearProgress variant="determinate" value={account.monthlyTokens === 0 ? 100 : Math.min(100, 100 * account.usedTokens / account.monthlyTokens)} />}
                  {account.role !== "owner" && (
                    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                      <Typography variant="caption">{account.permissions.includes("assistant:use") ? "چت فعال" : "چت غیرفعال"}</Typography>
                      <Button size="small" onClick={() => start(account)}>ویرایش دسترسی</Button>
                    </Stack>
                  )}
                </Stack>
              </Paper>
            ))}
          </Box>
          <Paper variant="outlined" component="form" onSubmit={saveAi} sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              <Box>
                <Typography variant="h6" component="h2">مصرف و یادگیری ایجنت‌ها</Typography>
                <Typography variant="body2" color="text.secondary">دورهٔ مصرف {control.period} · بازنشانی ابتدای ماه میلادی به وقت UTC</Typography>
              </Box>
              <FormControlLabel control={<Switch checked={learning} onChange={(event) => setLearning(event.target.checked)} />} label="یادگیری خودکار از روش‌های محاسبهٔ مستند" />
              <TextField label="سقف توکن کارهای خودکار سیستم" value={systemLimit} onChange={(event) => setSystemLimit(event.target.value)} slotProps={{ htmlInput: { inputMode: "numeric" } }} helperText={`${format(control.ai.systemUsedTokens)} توکن مصرف‌شده در این ماه. صفر، فراخوانی مدل برای کارهای خودکار را متوقف می‌کند.`} />
              <Stack direction={{ xs: "column", sm: "row" }} gap={1.5}>
                <TextField select label="ایجنت" value={selectedAgent} onChange={(event) => setSelectedAgent(event.target.value)} fullWidth>
                  {control.agents.map((agent) => <MenuItem key={agent.id} value={agent.id}>{agent.title}</MenuItem>)}
                </TextField>
                <TextField fullWidth label="سقف توکن ماهانهٔ ایجنت" value={agentLimits[selectedAgent] ?? ""} slotProps={{ htmlInput: { inputMode: "numeric" } }}
                  onChange={(event) => setAgentLimits({ ...agentLimits, [selectedAgent]: event.target.value })}
                  helperText={`${format(control.agents.find((item) => item.id === selectedAgent)?.usedTokens ?? 0)} توکن مصرف‌شده. خالی یعنی سقف مستقل ندارد.`} />
              </Stack>
              <Box><Button type="submit" variant="contained" disabled={busy}>ذخیرهٔ تنظیمات هوش مصنوعی</Button></Box>
            </Stack>
          </Paper>
        </>
      )}
      {control && draft && (
        <Dialog open fullWidth maxWidth="sm" onClose={() => { if (!busy) setDraft(null); }} aria-labelledby="account-editor-title">
          <Box component="form" onSubmit={saveAccount}>
            <DialogTitle id="account-editor-title">{editing ? "ویرایش حساب و دسترسی" : "ساخت حساب کاربری"}</DialogTitle>
            <DialogContent dividers>
              <Stack spacing={1.7}>
                {dialogError && <Alert severity="error">{dialogError}</Alert>}
                <Stack direction={{ xs: "column", sm: "row" }} gap={1.5}>
                  <TextField fullWidth required disabled={Boolean(editing)} autoComplete="off" label="نام کاربری" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} />
                  <TextField fullWidth required label="نام نمایشی" value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} />
                </Stack>
                <Stack direction={{ xs: "column", sm: "row" }} gap={1.5}>
                  <TextField fullWidth select disabled={Boolean(editing)} label="نقش" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as Role })}>
                    <MenuItem value="admin">Admin</MenuItem><MenuItem value="development">Development</MenuItem>
                  </TextField>
                  <TextField fullWidth label={editing ? "رمز جدید، اختیاری" : "رمز ورود"} required={!editing} autoComplete="new-password" type="password" value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} />
                </Stack>
                <Stack direction={{ xs: "column", sm: "row" }} gap={1} useFlexGap>
                  {editing && <FormControlLabel control={<Switch checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />} label="حساب فعال" />}
                  <FormControlLabel control={<Switch checked={draft.chatEnabled} onChange={(event) => setDraft({ ...draft, chatEnabled: event.target.checked })} />} label="چت‌بات فعال" />
                </Stack>
                <TextField required label="سقف توکن ماهانهٔ کاربر" value={draft.monthlyTokens} slotProps={{ htmlInput: { inputMode: "numeric" } }}
                  onChange={(event) => setDraft({ ...draft, monthlyTokens: event.target.value })} helperText="صفر، مدل زبانی را برای این حساب متوقف می‌کند. مسیر محلی می‌تواند فعال بماند." />
                <Accordion disableGutters defaultExpanded>
                  <AccordionSummary expandIcon={<ChevronDown size={18} />}>دسترسی‌های پلتفرم</AccordionSummary>
                  <AccordionDetails><Stack>
                    {control.permissions.map((id) => <FormControlLabel key={id} control={<Checkbox checked={draft.permissions.includes(id)} onChange={() => setDraft({ ...draft, permissions: toggle(draft.permissions, id) })} />} label={permissionLabels[id] ?? id} />)}
                  </Stack></AccordionDetails>
                </Accordion>
                <Accordion disableGutters>
                  <AccordionSummary expandIcon={<ChevronDown size={18} />}>بخش‌های مجاز چت‌بات</AccordionSummary>
                  <AccordionDetails><Stack>
                    <FormControlLabel control={<Switch checked={draft.chatSections === null} onChange={(event) => setDraft({ ...draft, chatSections: event.target.checked ? null : [] })} />} label="همهٔ بخش‌های مجاز نقش" />
                    {draft.chatSections !== null && control.sections.map(({ id, label }) => <FormControlLabel key={id} control={<Checkbox checked={draft.chatSections!.includes(id)} onChange={() => setDraft({ ...draft, chatSections: toggle(draft.chatSections!, id) })} />} label={label} />)}
                  </Stack></AccordionDetails>
                </Accordion>
                <Accordion disableGutters>
                  <AccordionSummary expandIcon={<ChevronDown size={18} />}>ایجنت‌های قابل استفاده</AccordionSummary>
                  <AccordionDetails><Stack>
                    <FormControlLabel control={<Switch checked={draft.agentIds === null} onChange={(event) => setDraft({ ...draft, agentIds: event.target.checked ? null : [] })} />} label="همهٔ ایجنت‌های مجاز نقش" />
                    {draft.agentIds !== null && control.agents.filter((agent) => agent.allowedForNonOwner).map(({ id, title }) => <FormControlLabel key={id} control={<Checkbox checked={draft.agentIds!.includes(id)} onChange={() => setDraft({ ...draft, agentIds: toggle(draft.agentIds!, id) })} />} label={title} />)}
                  </Stack></AccordionDetails>
                </Accordion>
              </Stack>
            </DialogContent>
            <DialogActions><Button disabled={busy} onClick={() => setDraft(null)}>انصراف</Button><Button disabled={busy} type="submit" variant="contained">ذخیرهٔ حساب</Button></DialogActions>
          </Box>
        </Dialog>
      )}
    </Stack>
  );
}
