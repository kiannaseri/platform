import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, Divider, IconButton,
  Paper, TextField, Tooltip, Typography,
} from "@mui/material";
import {
  Bot, BrainCircuit, CheckCircle2, FlaskConical, MessageSquareReply, RefreshCw,
  Send, ShieldCheck, Sparkles, Trash2, X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { assistantApi, type AssistantHistoryTurn, type AssistantResponseMode, type AssistantStatus } from "../../lib/api/assistantApi";
import { brand, semantic, surface } from "../../app/theme/palette";
import { useAssistantPreferencesStore } from "../../app/store/assistantPreferencesStore";
import ResponseModeSelector from "../../components/assistant/ResponseModeSelector";
import { responseModeLabel } from "../../components/assistant/responseModeMeta";
import { executionLabel, type ResponseExecution } from "../../lib/api/assistantApi";
import CalculationActions from "../../components/assistant/CalculationActions";
import ConversationPicker from "../../components/assistant/ConversationPicker";
import { useChatProgress } from "../../components/assistant/useChatProgress";
import type { AnalyticsPresentation } from "../../types/analytics";

export const AGENT_LAB_CONVERSATION_ID = "agent-lab";

interface LabMessage extends AssistantHistoryTurn {
  id: string;
  createdAt?: string;
  replyTo?: Pick<LabMessage, "id" | "role" | "text">;
  agentTrace?: string[];
  learnedOffline?: boolean;
  responseMode?: AssistantResponseMode;
  execution?: ResponseExecution;
  presentation?: AnalyticsPresentation;
  sourceQuestion?: string;
}

const roleLabel = { user: "شما", assistant: "دستیار هوشمند" } as const;

const LAB_TEST_PROMPTS = [
  "فروش ریالی سه ویزیتور برتر ماه قبل را با ماه جاری مقایسه کن و علت اختلاف را توضیح بده",
  "نرخ تحقق تارگت هر مرکز فروش را حساب کن و سه اقدام اولویت‌دار پیشنهاد بده",
  "رابطه فروش، مطالبات و تارگت را در یک تحلیل چندمرحله‌ای بررسی کن",
  "با فرض رشد تورم، سناریوی ماه آینده را با فرضیات شفاف تحلیل کن",
];

function contextualPrompt(text: string, replyTo: LabMessage | null): string {
  if (!replyTo) return text;
  const excerpt = replyTo.text.replace(/\s+/g, " ").trim().slice(0, 500);
  return `در پاسخ به پیام ${roleLabel[replyTo.role]}: «${excerpt}»\n\n${text}`;
}

function messageId(index: number, createdAt?: string): string {
  return `${createdAt ?? "history"}-${index}`;
}

export default function AgentChatLabPage() {
  const [conversationId, setConversationId] = useState(AGENT_LAB_CONVERSATION_ID);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LabMessage[]>([]);
  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<LabMessage | null>(null);
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const progressStage = useChatProgress(requestId, sending);
  const [error, setError] = useState<string | null>(null);
  const responseMode = useAssistantPreferencesStore((state) => state.responseMode);
  const setResponseMode = useAssistantPreferencesStore((state) => state.setResponseMode);
  const endRef = useRef<HTMLDivElement>(null);

  const history = useMemo<AssistantHistoryTurn[]>(
    () => messages.map(({ role, text }) => ({ role, text })),
    [messages],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [historyResult, statusResult] = await Promise.all([
        assistantApi.history(conversationId),
        assistantApi.status(),
      ]);
      setMessages(historyResult.history.map((turn, index) => ({
        ...turn,
        id: messageId(index, turn.createdAt),
        sourceQuestion: turn.role === "assistant" ? historyResult.history[index - 1]?.text : undefined,
      })));
      setStatus(statusResult);
    } catch {
      setError("خواندن وضعیت آزمایشگاه یا تاریخچه گفت‌وگو ناموفق بود.");
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, sending]);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || sending) return;
    const replySnapshot = replyTo;
    const userMessage: LabMessage = {
      id: `local-user-${Date.now()}`,
      role: "user",
      text,
      replyTo: replySnapshot ? { id: replySnapshot.id, role: replySnapshot.role, text: replySnapshot.text } : undefined,
    };
    setMessages((current) => [...current, userMessage]);
    setInput("");
    setReplyTo(null);
    setSending(true);
    const activeRequestId = crypto.randomUUID(); setRequestId(activeRequestId);
    setError(null);
    try {
      const response = await assistantApi.chat(
        contextualPrompt(text, replySnapshot),
        history,
        false,
        conversationId,
        responseMode,
        activeRequestId,
      );
      setMessages((current) => [...current, {
        id: `local-assistant-${Date.now()}`,
        role: "assistant",
        text: response.reply,
        agentTrace: response.agentTrace,
        learnedOffline: response.learnedOffline,
        responseMode: response.responseMode ?? responseMode,
        execution: response.execution,
        presentation: response.presentation,
        sourceQuestion: text,
      }]);
    } catch (requestError: unknown) {
      const responseMessage = typeof requestError === "object" && requestError && "response" in requestError
        ? (requestError as { response?: { data?: { reply?: string; error?: string } } }).response?.data
        : undefined;
      setError(responseMessage?.reply ?? responseMessage?.error ?? "ارسال پیام به موتور تحلیل ناموفق بود.");
    } finally {
      setSending(false);
    }
  };

  const clearHistory = async () => {
    setError(null);
    try {
      await assistantApi.clearHistory(conversationId);
      setMessages([]);
      setReplyTo(null);
    } catch {
      setError("پاک‌کردن تاریخچه آزمایشگاه ناموفق بود.");
    }
  };

  return (
    <Box sx={{ minHeight: "calc(100vh - 150px)" }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: { xs: "flex-start", md: "center" }, gap: 2, flexWrap: "wrap", mb: 2.5 }}>
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.2 }}>
            <FlaskConical size={27} color={brand.primaryLight} />
            <Typography variant="h5" fontWeight={900}>تست ایجنت و چت بات</Typography>
            <Chip size="small" label="گفت‌وگوی مستقل" color="primary" variant="outlined" />
          </Box>
          <Typography color="text.secondary" sx={{ mt: 0.8 }}>
            محیط کنترل‌شده برای آزمون فهم سؤال، مسیریابی ایجنت و ادامه مکالمه با Reply؛ تاریخچه این صفحه از چت اصلی جداست.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button variant="outlined" startIcon={<RefreshCw size={16} />} onClick={() => void load()} disabled={loading}>بازخوانی</Button>
          <Button color="error" variant="outlined" startIcon={<Trash2 size={16} />} onClick={() => void clearHistory()} disabled={!messages.length}>پاک‌کردن</Button>
        </Box>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "280px minmax(0, 1fr)" }, gap: 2, alignItems: "stretch" }}>
        <Paper elevation={0} sx={{ p: 2, border: `1px solid ${surface.border}`, background: surface.glassStrong }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
            <BrainCircuit size={21} color={brand.primaryLight} />
            <Typography fontWeight={850}>وضعیت موتور</Typography>
          </Box>
          {loading && !status ? <CircularProgress size={24} /> : <Box sx={{ display: "grid", gap: 1.1 }}>
            <StatusRow icon={<Sparkles size={16} />} label="مدل زبانی" active={Boolean(status?.languageModelAvailable)} detail={status?.languageModelAvailable ? [status.model, status.languageModelMessage].filter(Boolean).join(" — ") : status?.languageModelMessage ?? "در حال بررسی اتصال"} />
            <StatusRow icon={<Bot size={16} />} label="ایجنت‌های قطعی" active={Boolean(status?.deterministicAnalyticsAvailable)} detail="محاسبه و تحلیل داده" />
            <StatusRow icon={<ShieldCheck size={16} />} label="کنترل دسترسی" active detail="محدودیت نقش در سرور" />
          </Box>}
          <Divider sx={{ my: 2 }} />
          <ResponseModeSelector mode={responseMode} onChange={setResponseMode} disabled={sending} />
          <ConversationPicker value={conversationId} onChange={setConversationId} disabled={sending || loading} scope="lab" />
          <Divider sx={{ my: 2 }} />
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.9 }}>
            پاسخ Reply به‌صورت زمینه صریح همراه پرسش ارسال می‌شود تا مدل و ایجنت بدانند پیام جدید ادامه کدام بخش مکالمه است.
          </Typography>
          <Divider sx={{ my: 2 }} />
          <Typography variant="caption" fontWeight={850}>سناریوهای پیشنهادی تست</Typography>
          <Box sx={{ display: "grid", gap: 0.75, mt: 1 }}>
            {LAB_TEST_PROMPTS.map((prompt, index) => <Button key={prompt} size="small" variant="text" onClick={() => setInput(prompt)} sx={{ justifyContent: "flex-start", textAlign: "right", lineHeight: 1.65 }}>آزمون {index + 1}: {prompt}</Button>)}
          </Box>
        </Paper>

        <Paper elevation={0} sx={{ minHeight: 620, overflow: "hidden", border: `1px solid ${surface.borderStrong}`, background: surface.glassStrong, display: "flex", flexDirection: "column" }}>
          <Box sx={{ px: 2.25, py: 1.6, borderBottom: `1px solid ${surface.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}><Bot size={20} /><Typography fontWeight={850}>مکالمه آزمایشی</Typography></Box>
            <Typography variant="caption" color="text.secondary">شناسه: agent-lab</Typography>
          </Box>

          <Box sx={{ flex: 1, minHeight: 420, maxHeight: "calc(100vh - 390px)", overflowY: "auto", p: { xs: 1.5, md: 2.5 }, display: "flex", flexDirection: "column", gap: 1.5 }}>
            {loading && !messages.length ? <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : null}
            {!loading && !messages.length ? (
              <Box sx={{ flex: 1, display: "grid", placeItems: "center", textAlign: "center", px: 2 }}>
                <Box><Bot size={42} color={brand.primaryLight} /><Typography fontWeight={850} sx={{ mt: 1 }}>آزمایش را با یک سؤال واقعی شروع کنید</Typography><Typography variant="body2" color="text.secondary" sx={{ mt: 0.8 }}>روی هر پیام می‌توانید Reply بزنید و همان مسیر گفتگو را ادامه دهید.</Typography></Box>
              </Box>
            ) : null}
            {messages.map((message) => (
              <Box key={message.id} sx={{ alignSelf: message.role === "user" ? "flex-start" : "flex-end", width: { xs: "94%", md: "min(78%, 760px)" } }}>
                <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, flexDirection: message.role === "user" ? "row" : "row-reverse" }}>
                  <Avatar sx={{ width: 32, height: 32, bgcolor: message.role === "user" ? brand.primary : brand.primaryDark, border: `1px solid ${surface.borderStrong}` }}>
                    {message.role === "user" ? <FlaskConical size={16} /> : <Bot size={17} />}
                  </Avatar>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Paper elevation={0} sx={{ p: 1.5, background: message.role === "user" ? "rgba(0,96,96,.22)" : surface.glass, border: `1px solid ${message.role === "user" ? brand.primary : surface.border}` }}>
                      {message.replyTo && <Box sx={{ mb: 1, p: 1, borderRight: `3px solid ${brand.primaryLight}`, bgcolor: "rgba(75,201,192,.06)", borderRadius: 1 }}><Typography variant="caption" color="primary.light">در پاسخ به {roleLabel[message.replyTo.role]}</Typography><Typography variant="caption" display="block" color="text.secondary" noWrap>{message.replyTo.text}</Typography></Box>}
                      <Box sx={{ direction: "rtl", textAlign: "right", lineHeight: 1.9, overflowWrap: "anywhere", "& p": { my: 0.4 }, "& table": { width: "100%", borderCollapse: "collapse" }, "& th, & td": { border: `1px solid ${surface.border}`, p: 0.7 } }}>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
                        {message.role === "assistant" && (message.responseMode || message.agentTrace?.length || message.learnedOffline) && <Box sx={{ display: "flex", gap: 0.6, flexWrap: "wrap", mt: 1 }}>
                          {message.responseMode && <Chip size="small" color="primary" variant="outlined" label={`حالت: ${responseModeLabel(message.responseMode)}`} />}
                          {message.execution && <Chip size="small" variant="outlined" label={`اجرا: ${executionLabel(message.execution)}`} title={message.execution.fallbackReason ?? message.execution.tools.join("، ")} />}
                          {message.learnedOffline && <Chip size="small" color="success" variant="outlined" label="آموخته آفلاین" />}
                          {message.agentTrace?.map((id) => <Chip key={id} size="small" variant="outlined" label={id} sx={{ direction: "ltr" }} />)}
                        </Box>}
                        {message.role === "assistant" && message.sourceQuestion && <CalculationActions presentation={message.presentation} question={message.sourceQuestion} answer={message.text} />}
                      </Box>
                    </Paper>
                    <Tooltip title="پاسخ به این پیام">
                      <IconButton size="small" aria-label="پاسخ به پیام" onClick={() => setReplyTo(message)} sx={{ mt: 0.3 }}><MessageSquareReply size={16} /></IconButton>
                    </Tooltip>
                  </Box>
                </Box>
              </Box>
            ))}
            {sending && <Box sx={{ alignSelf: "flex-end", display: "flex", alignItems: "center", gap: 1, color: "text.secondary" }}><CircularProgress size={17} /><Typography variant="caption">در حال دریافت پاسخ از {responseModeLabel(responseMode)}…</Typography></Box>}
            <div ref={endRef} />
            {sending && <Typography role="status" variant="caption">{progressStage || "در حال بررسی سؤال…"}</Typography>}
          </Box>

          <Box sx={{ p: 1.5, borderTop: `1px solid ${surface.border}`, bgcolor: surface.glass }}>
            {replyTo && <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, p: 1, mb: 1, borderRadius: 1.5, bgcolor: "rgba(75,201,192,.07)", border: `1px solid ${surface.border}` }}><Box sx={{ minWidth: 0 }}><Typography variant="caption" color="primary.light">در پاسخ به {roleLabel[replyTo.role]}</Typography><Typography variant="caption" display="block" color="text.secondary" noWrap>{replyTo.text}</Typography></Box><IconButton size="small" aria-label="لغو پاسخ" onClick={() => setReplyTo(null)}><X size={16} /></IconButton></Box>}
            <Box sx={{ display: "flex", gap: 1, alignItems: "flex-end" }}>
              <TextField
                fullWidth multiline maxRows={5} value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
                placeholder={replyTo ? "ادامه پاسخ خود را بنویسید…" : "یک سؤال تحلیلی یا سناریوی تست بنویسید…"}
                disabled={sending}
              />
              <IconButton color="primary" aria-label="ارسال پیام" onClick={() => void sendMessage()} disabled={!input.trim() || sending} sx={{ width: 48, height: 48, border: `1px solid ${surface.borderStrong}`, bgcolor: "rgba(0,96,96,.18)" }}><Send size={20} /></IconButton>
            </Box>
          </Box>
        </Paper>
      </Box>
    </Box>
  );
}

function StatusRow({ icon, label, active, detail }: { icon: ReactNode; label: string; active: boolean; detail: string }) {
  return <Box sx={{ display: "grid", gridTemplateColumns: "28px 1fr auto", gap: 1, alignItems: "center", p: 1, borderRadius: 1.5, bgcolor: surface.glass }}><Box sx={{ color: brand.primaryLight, display: "grid", placeItems: "center" }}>{icon}</Box><Box sx={{ minWidth: 0 }}><Typography variant="body2" fontWeight={800}>{label}</Typography><Typography variant="caption" color="text.secondary" noWrap display="block">{detail}</Typography></Box><CheckCircle2 size={17} color={active ? semantic.positive : semantic.danger} /></Box>;
}
