import { useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Select, TextField } from "@mui/material";
import { Plus, Pencil } from "lucide-react";
import { assistantApi, type ConversationSummary } from "../../lib/api/assistantApi";

export default function ConversationPicker({ value, onChange, disabled = false, scope = "main" }: { value: string; onChange: (id: string) => void; disabled?: boolean; scope?: "main" | "lab" }) {
  const [items, setItems] = useState<ConversationSummary[]>([]); const [search, setSearch] = useState(""); const [editing, setEditing] = useState<"new" | "rename" | null>(null); const [title, setTitle] = useState(""); const [error, setError] = useState<string | null>(null);
  const load = () => assistantApi.conversations(search).then(setItems).catch(() => setError("فهرست گفتگوها بارگذاری نشد."));
  useEffect(() => { let active = true; const timer = setTimeout(() => { assistantApi.conversations(search).then((rows) => { if (active) setItems(rows); }).catch(() => { if (active) setError("جستجوی گفتگوها انجام نشد."); }); }, 250); return () => { active = false; clearTimeout(timer); }; }, [search, value]);
  const save = async () => { try { if (editing === "new") { const row = await assistantApi.createConversation(title, scope); onChange(row.id); } else await assistantApi.renameConversation(value, title); setEditing(null); await load(); } catch { setError("عنوان گفتگو ذخیره نشد."); } };
  return <Box sx={{ py: 1, display: "grid", gap: 1 }}>
    <TextField size="small" label="جستجو در عنوان و متن گفتگوها" value={search} onChange={(event) => setSearch(event.target.value)} disabled={disabled} />
    <Box sx={{ display: "flex", gap: 0.5 }}><Select size="small" fullWidth value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-label="انتخاب گفتگو">
      {!items.some((item) => item.id === value) && <MenuItem value={value}>{value === "main" ? "گفتگوی اصلی" : "گفتگوی انتخاب‌شده"}</MenuItem>}
      {items.filter((item) => scope === "lab" ? item.id === "agent-lab" || item.id.startsWith("lab_") : item.id !== "agent-lab" && !item.id.startsWith("lab_")).map((item) => <MenuItem key={item.id} value={item.id}>{item.title}</MenuItem>)}
    </Select><IconButton disabled={disabled} aria-label="گفتگوی جدید" onClick={() => { setEditing("new"); setTitle(""); }}><Plus size={18} /></IconButton><IconButton disabled={disabled} aria-label="تغییر نام گفتگو" onClick={() => { setEditing("rename"); setTitle(items.find((item) => item.id === value)?.title ?? ""); }}><Pencil size={16} /></IconButton></Box>
    {error && <Alert severity="warning" onClose={() => setError(null)}>{error}</Alert>}
    <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} fullWidth maxWidth="xs"><DialogTitle>{editing === "new" ? "گفتگوی جدید" : "تغییر نام گفتگو"}</DialogTitle><DialogContent><TextField autoFocus fullWidth sx={{ mt: 1 }} label="نام گفتگو" value={title} onChange={(event) => setTitle(event.target.value)} inputProps={{ maxLength: 100 }} /></DialogContent><DialogActions><Button onClick={() => setEditing(null)}>لغو</Button><Button disabled={!title.trim()} onClick={() => void save()}>ذخیره</Button></DialogActions></Dialog>
  </Box>;
}
