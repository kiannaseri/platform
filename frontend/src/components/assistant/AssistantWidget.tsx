import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from "react";
import { Backdrop, Box, Button, Chip, Fade, IconButton, Modal, TextField, Tooltip, Typography } from "@mui/material";
import { CacheProvider, keyframes } from "@emotion/react";
import { X, Send, Paperclip, ImagePlus, Mic, MicOff, CircleX, ChartNoAxesCombined, ThumbsUp, ThumbsDown } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { surface, glassBlur, brand, brandGrey } from "../../app/theme/palette";
import { plainCache } from "../../app/theme/plainCache";
import { assistantApi, type AssistantHistoryTurn, type AssistantResponseMode, type AssistantStatus, type PendingAssistantAction } from "../../lib/api/assistantApi";
import { useAuthStore } from "../../app/store/authStore";
import { useAssistantPreferencesStore } from "../../app/store/assistantPreferencesStore";
import aiIcon from "../../assets/ai-icon.png";
import type { AnalyticsPresentation } from "../../types/analytics";
import ResponseModeSelector from "./ResponseModeSelector";
import { responseModeLabel } from "./responseModeMeta";
import { executionLabel, type ResponseExecution } from "../../lib/api/assistantApi";
import CalculationActions from "./CalculationActions";
import ConversationPicker from "./ConversationPicker";
import { useChatProgress } from "./useChatProgress";

const GeneratedAnalysisModal = lazy(() => import("./GeneratedAnalysisModal"));

// ---------- Web Speech API — تایپ‌های پایه در lib.dom.d.ts موجودند (Speech
// RecognitionEvent/ErrorEvent) ولی خودِ کلاس SpeechRecognition و پرچم‌های
// window.SpeechRecognition/webkitSpeechRecognition تعریف نشده‌اند؛ همین‌جا حداقلِ
// لازم برایش اعلام می‌شود. یک قابلیت مرورگر-محور و رایگان است (بدون API پولی)،
// فقط روی مرورگرهای مبتنی بر Chromium به‌خوبی کار می‌کند؛ در بقیه دکمه‌ی میکروفون
// اصلاً نمایش داده نمی‌شود (رجوع کنید به speechSupported پایین‌تر).
interface MinimalSpeechRecognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
}
interface SpeechRecognitionConstructor {
  new (): MinimalSpeechRecognition;
}
declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

// تعداد نوبت‌های اخیر گفتگو که برای پاسخ سریع همراه پیام می‌رود. نسخه مرجع مکالمه
// سمت سرور و به تفکیک کاربر نگهداری می‌شود؛ این تاریخچه فقط پشتیبان همان زمینه است.
const MAX_HISTORY_TURNS = 20;

const FAB_SIZE = { xs: 48, sm: 56 };
const FAB_OFFSET = { xs: 16, sm: 24 };

// ---------- حباب معرفیِ دستیار هوشمند (فقط یک‌بار در هر نشست ورود) ----------
// چند ثانیه بعد از بارگذاری داشبورد، یک حباب کوچک بالای دکمه‌ی شناور دستیار
// هوشمند ظاهر می‌شود تا آن را به کاربر معرفی کند — نه یک مودال (هیچ‌چیزی را
// مسدود نمی‌کند)، خودش بعد از چند ثانیه محو می‌شود، یا با کلیک روی هر جای صفحه
// (خودِ حباب، دکمه‌ی شناور، یا هر جای دیگر) زودتر بسته می‌شود. «یک‌بار در هر
// نشست ورود» عمداً از طریق فلگ hintShown در authStore تضمین می‌شود، نه یک
// useRef محلی: در حالت توسعه (React StrictMode) افکت‌ها یک‌بار mount/cleanup/
// mount دوباره می‌شوند؛ یک ref محلی در برابر این چرخه محافظت نمی‌کند و باعث
// نمایش و بلافاصله محوشدنِ حباب می‌شد (باگ واقعی که دیده شد) — فلگ مشترک در
// استور، چون به یک instance خاص از کامپوننت وابسته نیست، مقاوم است.
const HINT_REVEAL_DELAY_MS = 3200;
const HINT_AUTO_DISMISS_MS = 7000;
const HINT_TEXT = "من دستیار هوشمند Mindway هستم — هر سوالی درباره‌ی کسب‌وکارت داری بپرس!";

const bubbleIn = keyframes`
  from { opacity: 0; transform: translateY(10px) scale(0.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
`;

// پنل دیگر یک popover کوچک نزدیک دکمه نیست — دقیقاً مثل سایدبار (منوی همبرگری در
// هدر) از لبه‌ی صفحه باز می‌شود، با این تفاوت که سایدبار از راست باز می‌شود و این
// پنل، آینه‌ی آن، از چپ. عرض تقریباً نصف صفحه تا مارک‌داون (جدول/لیست/بولد) واقعاً
// جا برای نفس کشیدن داشته باشد؛ در موبایل نزدیک به تمام‌عرض چون نصفِ یک صفحه‌ی
// کوچک عملاً غیرقابل‌استفاده است.
const PANEL_WIDTH = { xs: "100%", sm: "72vw", md: "50vw" };
const PANEL_MAX_WIDTH = 720;

let messageSeq = 0;
function nextId(): string {
  messageSeq += 1;
  return `m${messageSeq}`;
}

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  text: string;
  // فقط برای نمایش محلی پیوستِ کاربر (data URL) — هیچ‌وقت به بک‌اند فرستاده نمی‌شود
  // (رجوع کنید به assistantApi.chat: فقط یک فلگ hasImage می‌رود، نه این محتوا).
  imageDataUrl?: string;
  presentation?: AnalyticsPresentation;
  sourceQuestion?: string;
  feedbackSent?: boolean;
  pendingAction?: PendingAssistantAction;
  actionResolved?: boolean;
  agentTrace?: string[];
  learnedOffline?: boolean;
  responseMode?: AssistantResponseMode;
  execution?: ResponseExecution;
}

const ownerGreeting = "سلام! من دستیار هوشمند شما هستم و می‌تونم با داده‌های واقعی سیستم، گزارش‌ها و محاسبات مدیریتی را تحلیل کنم.\n\nمثلاً بپرس: «فروش این ماه چقدر بوده؟» یا «وضعیت وصول چطوره؟»";
const adminGreeting = "سلام! من دستیار هوشمند شما هستم و می‌تونم درباره فروش، مطالبات، مشتریان، تارگت‌ها و هشدارهای عملیاتی با داده‌های واقعی سیستم کمک کنم.\n\nمثلاً بپرس: «فروش این ماه چقدر بوده؟» یا «وضعیت وصول چطوره؟»";

const QUICK_PROMPTS = [
  "وضعیت کلی شرکت را با KPI نشان بده",
  "فروش شش ماه اخیر را با نمودار نمایش بده",
  "وضعیت مطالبات و نرخ وصول را تحلیل کن",
  "موجودی انبار را به شکل کارت نشان بده",
];

const bounceDot = keyframes`
  0%, 80%, 100% { transform: translateY(0); opacity: 0.45; }
  40% { transform: translateY(-4px); opacity: 1; }
`;

function TypingIndicator() {
  return (
    <Box sx={{ display: "flex", justifyContent: "flex-start" }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.6,
          px: 1.75,
          py: 1.25,
          borderRadius: "14px 14px 14px 4px",
          bgcolor: surface.glassHover,
          border: `1px solid ${surface.border}`,
        }}
      >
        {[0, 1, 2].map((i) => (
          <Box
            key={i}
            sx={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              bgcolor: "text.secondary",
              animation: `${bounceDot} 1.2s ease-in-out ${i * 0.15}s infinite`,
              "@media (prefers-reduced-motion: reduce)": { animation: "none" },
            }}
          />
        ))}
      </Box>
    </Box>
  );
}

// نگاشت تگ‌های Markdown به کامپوننت‌های MUI — فقط برای پیام‌های دستیار استفاده می‌شود
// (پیام‌های خودِ کاربر متن خام‌اند، چون هیچ‌وقت خودشان قالب‌بندی تولید نمی‌کنند).
// تمام تورفتگی‌های فهرست عمداً با ویژگی منطقی «paddingInlineStart» نوشته شده‌اند
// (نه «pl»ی MUI که به padding-left فیزیکی ترجمه می‌شود) تا مستقل از این‌که این
// زیردرخت در کدام emotion cache است، در چیدمان RTL برنامه (dir="rtl" روی <html>)
// به‌صورت خودکار سمت درست (راست) تورفتگی بگیرند و نشانه‌ی بولت هم‌جهت متن بماند.
const markdownComponents: Components = {
  p: ({ children }) => (
    <Typography variant="body2" sx={{ lineHeight: 1.7, m: 0 }}>
      {children}
    </Typography>
  ),
  strong: ({ children }) => (
    <Box component="strong" sx={{ fontWeight: 800 }}>
      {children}
    </Box>
  ),
  em: ({ children }) => (
    <Box component="em" sx={{ fontStyle: "italic" }}>
      {children}
    </Box>
  ),
  ul: ({ children }) => (
    <Box
      component="ul"
      sx={{ m: 0, paddingInlineStart: "1.4em", display: "flex", flexDirection: "column", gap: 0.4 }}
    >
      {children}
    </Box>
  ),
  ol: ({ children }) => (
    <Box
      component="ol"
      sx={{ m: 0, paddingInlineStart: "1.4em", display: "flex", flexDirection: "column", gap: 0.4 }}
    >
      {children}
    </Box>
  ),
  li: ({ children }) => (
    <Typography component="li" variant="body2" sx={{ lineHeight: 1.7 }}>
      {children}
    </Typography>
  ),
  a: ({ children, href }) => (
    <Typography
      component="a"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      variant="body2"
      sx={{ color: brand.primary, fontWeight: 700, textDecoration: "underline" }}
    >
      {children}
    </Typography>
  ),
  code: ({ children }) => (
    <Box
      component="code"
      sx={{
        fontFamily: "monospace",
        fontSize: "0.85em",
        bgcolor: surface.glassHover,
        px: 0.5,
        py: 0.15,
        borderRadius: "4px",
        direction: "ltr",
        unicodeBidi: "isolate",
      }}
    >
      {children}
    </Box>
  ),
  pre: ({ children }) => (
    <Box
      component="pre"
      sx={{ m: 0, overflowX: "auto", bgcolor: surface.glassHover, borderRadius: "8px", p: 1 }}
    >
      {children}
    </Box>
  ),
  // هدینگ‌ها را انتظار نداریم (به مدل گفته شده لازم نیست)، ولی اگر مدل هرازگاهی تولیدشان
  // کرد، به‌جای فونت غول‌آسای h1..h6 پیش‌فرض مرورگر، همان‌قدر برجسته‌ی یک جمله‌ی کلیدی نشان بده.
  h1: ({ children }) => (
    <Typography variant="subtitle2" fontWeight={800} sx={{ m: 0 }}>
      {children}
    </Typography>
  ),
  h2: ({ children }) => (
    <Typography variant="subtitle2" fontWeight={800} sx={{ m: 0 }}>
      {children}
    </Typography>
  ),
  h3: ({ children }) => (
    <Typography variant="subtitle2" fontWeight={800} sx={{ m: 0 }}>
      {children}
    </Typography>
  ),
  // جدول (GFM، از طریق remarkGfm) — در تحلیل‌های تحلیلی (مثل «وضعیت کلی شرکت»)، مدل
  // اغلب برای مقایسه‌ی چند حوزه/کالا از جدول استفاده می‌کند؛ بدون این استایل، همان
  // نحو خام «| ستون | ستون |» را می‌بینیم — دقیقاً همان مشکل «شلوغی» که قرار است رفع شود.
  // چون حباب گفتگو باریک است، جدول در یک container با اسکرول افقی مستقل پیچیده شده
  // (نه اسکرول کل صفحه) تا جدول‌های پهن چیدمان را نشکنند.
  table: ({ children }) => (
    <Box sx={{ overflowX: "auto", borderRadius: "8px", border: `1px solid ${surface.border}` }}>
      <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", fontSize: "0.8125rem" }}>
        {children}
      </Box>
    </Box>
  ),
  thead: ({ children }) => (
    <Box component="thead" sx={{ bgcolor: surface.glassHover }}>
      {children}
    </Box>
  ),
  tbody: ({ children }) => <Box component="tbody">{children}</Box>,
  tr: ({ children }) => (
    <Box component="tr" sx={{ "&:not(:last-of-type)": { borderBottom: `1px solid ${surface.border}` } }}>
      {children}
    </Box>
  ),
  th: ({ children }) => (
    <Box component="th" sx={{ textAlign: "start", fontWeight: 800, px: 1, py: 0.6, whiteSpace: "nowrap" }}>
      {children}
    </Box>
  ),
  td: ({ children }) => (
    <Box component="td" sx={{ textAlign: "start", px: 1, py: 0.6, verticalAlign: "top" }}>
      {children}
    </Box>
  ),
};

// شبکه‌ی ایمنی: system prompt صریحاً به مدل گفته هیچ تگ خام HTML ننویسد (فقط Markdown خالص)،
// ولی این مدل رایگان روی Groq گاهی همچنان برای شکستن خط داخل سلول جدول از <br> استفاده
// می‌کند (دیده‌شده در تست واقعی). چون react-markdown عمداً بدون افزونه‌ی رندر HTML خام کار
// می‌کند (تا هیچ HTML/اسکریپتی از پاسخ مدل مستقیم اجرا نشود — یک ملاحظه‌ی امنیتی، نه فقط
// زیبایی‌شناسی)، بدون این تبدیل چنین تگی به‌صورت متن خام «<br>» به کاربر نشان داده می‌شد —
// دقیقاً همان جمع‌وجورنبودنی که این تغییرات قرار است رفع کنند. اینجا آن را به یک جداکننده‌ی
// طبیعی فارسی تبدیل می‌کنیم، نه این‌که تگ خام را رندر کنیم.
function sanitizeAssistantMarkdown(text: string): string {
  return text.replace(/<br\s*\/?>/gi, "؛ ");
}

function MessageBubble({ message, onOpenPresentation, onFeedback, onAction }: { message: ChatMessage; onOpenPresentation: (presentation: AnalyticsPresentation) => void; onFeedback: (message: ChatMessage, rating: "helpful" | "incorrect") => void; onAction: (message: ChatMessage, action: "confirm" | "cancel") => void }) {
  const isUser = message.role === "user";
  return (
    <Box sx={{ display: "flex", justifyContent: isUser ? "flex-end" : "flex-start" }}>
      <Box
        sx={{
          maxWidth: "82%",
          px: 1.75,
          py: 1.1,
          borderRadius: isUser ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
          backgroundImage: isUser ? `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})` : "none",
          bgcolor: isUser ? "transparent" : surface.glassHover,
          border: isUser ? "none" : `1px solid ${surface.border}`,
          color: isUser ? "#fff" : "text.primary",
        }}
      >
        {isUser ? (
          <Box sx={{ display: "flex", flexDirection: "column", gap: message.imageDataUrl ? 0.75 : 0 }}>
            {message.imageDataUrl && (
              <Box
                component="img"
                src={message.imageDataUrl}
                alt="تصویر پیوست‌شده"
                sx={{ maxWidth: "100%", maxHeight: 160, borderRadius: "10px", objectFit: "cover", display: "block" }}
              />
            )}
            {message.text && (
              <Typography variant="body2" sx={{ whiteSpace: "pre-line", lineHeight: 1.7 }}>
                {message.text}
              </Typography>
            )}
          </Box>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.9 }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
              {sanitizeAssistantMarkdown(message.text)}
            </ReactMarkdown>
            {(message.responseMode || message.agentTrace?.length || message.learnedOffline) && (
              <Box sx={{ display: "flex", gap: 0.6, flexWrap: "wrap", alignItems: "center" }}>
                {message.responseMode && <Chip size="small" color="primary" variant="outlined" label={`حالت: ${responseModeLabel(message.responseMode)}`} />}
                {message.execution && <Tooltip title={message.execution.fallbackReason ? `مسیر جایگزین: ${message.execution.fallbackReason}` : message.execution.tools.join("، ")}><Chip size="small" variant="outlined" label={`اجرا: ${executionLabel(message.execution)}`} /></Tooltip>}
                {message.learnedOffline && <Chip size="small" color="success" variant="outlined" label="آموخته آفلاین" />}
                {message.agentTrace?.map((agentId) => <Chip key={agentId} size="small" variant="outlined" label={agentId} sx={{ direction: "ltr" }} />)}
              </Box>
            )}
            {message.presentation && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<ChartNoAxesCombined size={15} />}
                onClick={() => onOpenPresentation(message.presentation!)}
                sx={{ alignSelf: "flex-start", mt: 0.25 }}
              >
                نمایش تحلیل تصویری
              </Button>
            )}
            {message.sourceQuestion && <CalculationActions presentation={message.presentation} question={message.sourceQuestion} answer={message.text} />}
            {message.pendingAction && !message.actionResolved && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, p: 1, borderRadius: "10px", border: `1px solid ${brand.primary}`, bgcolor: "rgba(0,96,96,.08)" }}>
                <Typography variant="caption" fontWeight={800}>{message.pendingAction.title}</Typography>
                <Typography variant="caption">{message.pendingAction.summary}</Typography>
                <Box sx={{ display: "flex", gap: 0.75 }}>
                  <Button size="small" variant="contained" onClick={() => onAction(message, "confirm")}>تأیید و اجرا</Button>
                  <Button size="small" variant="outlined" color="inherit" onClick={() => onAction(message, "cancel")}>لغو</Button>
                </Box>
              </Box>
            )}
            {message.sourceQuestion && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, opacity: 0.78 }}>
                <Typography variant="caption">{message.feedbackSent ? "بازخورد ثبت شد" : "این پاسخ مفید بود؟"}</Typography>
                {!message.feedbackSent && <>
                  <IconButton size="small" aria-label="پاسخ مفید بود" onClick={() => onFeedback(message, "helpful")}><ThumbsUp size={14} /></IconButton>
                  <IconButton size="small" aria-label="پاسخ نادرست بود" onClick={() => onFeedback(message, "incorrect")}><ThumbsDown size={14} /></IconButton>
                </>}
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default function AssistantWidget() {
  const [conversationId, setConversationId] = useState("main");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const progressStage = useChatProgress(requestId, loading);
  const [showHint, setShowHint] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; name: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [activePresentation, setActivePresentation] = useState<AnalyticsPresentation | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatus | null>(null);
  const responseMode = useAssistantPreferencesStore((state) => state.responseMode);
  const setResponseMode = useAssistantPreferencesStore((state) => state.setResponseMode);
  const greetedRef = useRef(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<MinimalSpeechRecognition | null>(null);

  // پشتیبانی مرورگر از Web Speech API فقط یک‌بار (نه هر رندر) بررسی می‌شود — فقط
  // روی مرورگرهای مبتنی بر Chromium به‌خوبی کار می‌کند؛ در بقیه دکمه‌ی میکروفون
  // اصلاً رندر نمی‌شود (نه غیرفعال‌نمایش‌داده‌شده) تا رابط کاربری برای آن‌ها شکسته/
  // گمراه‌کننده به نظر نرسد.
  const [speechSupported] = useState(
    () => typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition)
  );

  function scrollToBottom() {
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  // هر بار که پنل بسته می‌شود، اگر ضبط صدا در حال انجام بود متوقفش کن — تا میکروفون
  // مرورگر بی‌دلیل روشن نماند.
  useEffect(() => {
    if (!open) recognitionRef.current?.stop();
  }, [open]);

  function toggleListening() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) return;
    const recognition = new Ctor();
    recognition.lang = "fa-IR";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  function handleAttachClick() {
    fileInputRef.current?.click();
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // تا انتخاب دوباره‌ی همان فایل هم رویداد change را دوباره تحریک کند
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAttachedImage({ dataUrl: reader.result, name: file.name });
      }
    };
    reader.readAsDataURL(file);
  }

  function removeAttachedImage() {
    setAttachedImage(null);
  }

  // بعد از یک تاخیر کوتاه از mount شدن (یعنی از بارگذاری داشبورد بعد از ورود)،
  // یک‌بار حباب معرفی را نشان می‌ده — مگر این‌که همان لحظه مودال «خلاصه‌ی اجرایی»
  // باز باشد (overviewOpen در authStore)، که در آن صورت صبر می‌کند تا آن مودال
  // بسته شود و بلافاصله بعدش نشان می‌دهد، تا دو تا هم‌زمان روی صفحه نباشند.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    function reveal() {
      if (cancelled || useAuthStore.getState().hintShown) return;
      useAuthStore.getState().setHintShown(true);
      setShowHint(true);
    }

    function attemptReveal() {
      if (useAuthStore.getState().overviewOpen) {
        unsubscribe = useAuthStore.subscribe((state) => {
          if (!state.overviewOpen) {
            unsubscribe?.();
            unsubscribe = null;
            reveal();
          }
        });
        return;
      }
      reveal();
    }

    const delayTimer = setTimeout(attemptReveal, HINT_REVEAL_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(delayTimer);
      unsubscribe?.();
    };
  }, []);

  // خودکار محو می‌شود بعد از چند ثانیه...
  useEffect(() => {
    if (!showHint) return;
    const t = setTimeout(() => setShowHint(false), HINT_AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [showHint]);

  // ...یا با یک کلیک روی هر جای صفحه (خودِ حباب، دکمه‌ی شناور، یا هر جای دیگر)
  // زودتر بسته می‌شود — این یک popover مسدودکننده نیست، پس محدودکردن دامنه‌ی
  // «کلیک بیرون» به یک المان خاص لازم نیست، هر کلیکی باید ببندش.
  useEffect(() => {
    if (!showHint) return;
    function dismiss() {
      setShowHint(false);
    }
    document.addEventListener("mousedown", dismiss);
    return () => document.removeEventListener("mousedown", dismiss);
  }, [showHint]);

  function handleOpen() {
    setOpen(true);
    setShowHint(false);
    if (!greetedRef.current) {
      greetedRef.current = true;
      const canReadPnl = useAuthStore.getState().user?.permissions.includes("pnl:read") ?? false;
      assistantApi.history(conversationId).then(({ history }) => {
        setMessages((current) => current.length ? current : history.length
          ? history.map((turn, index) => ({ id: nextId(), role: turn.role, text: turn.text, presentation: turn.presentation, sourceQuestion: turn.role === "assistant" ? history[index - 1]?.text : undefined }))
          : [{ id: nextId(), role: "assistant", text: canReadPnl ? ownerGreeting : adminGreeting }]);
        scrollToBottom();
      }).catch(() => {
        setMessages((current) => current.length ? current
          : [{ id: nextId(), role: "assistant", text: canReadPnl ? ownerGreeting : adminGreeting }]);
      });
    }
    scrollToBottom();
    assistantApi.status().then(setAssistantStatus).catch(() => setAssistantStatus(null));
  }

  function handleClose() {
    setOpen(false);
  }

  async function changeConversation(id: string) {
    if (loading) return;
    setLoading(true); setRequestId(null); setInput("");
    try { const { history } = await assistantApi.history(id); setConversationId(id); setMessages(history.map((turn, index) => ({ id: nextId(), role: turn.role, text: turn.text, presentation: turn.presentation, sourceQuestion: turn.role === "assistant" ? history[index - 1]?.text : undefined }))); }
    catch { setMessages([{ id: nextId(), role: "assistant", text: "گفتگو بارگذاری نشد؛ دوباره تلاش کنید." }]); }
    finally { setLoading(false); }
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    // یا متن، یا تصویر — حداقل یکی لازم است (پیام کاملاً خالی ارسال نمی‌شود).
    if ((!text && !attachedImage) || loading) return;

    // تاریخچه‌ی ارسالی به بک‌اند از روی همین پیام‌های نمایشی ساخته می‌شود (پیام
    // خوش‌آمدگویی ثابت ابتدای گفتگو هم به‌عنوان یک نوبت assistant لحاظ می‌شود، چون
    // مدل باید بداند قبلاً چه معرفی‌ای از خودش کرده) — پیش از افزودن پیام جدید کاربر.
    const history: AssistantHistoryTurn[] = messages
      .slice(-MAX_HISTORY_TURNS)
      .map((m) => ({ role: m.role, text: m.text }));

    const hadImage = !!attachedImage;
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "user", text, imageDataUrl: attachedImage?.dataUrl },
    ]);
    setInput("");
    setAttachedImage(null);
    setLoading(true);
    const activeRequestId = crypto.randomUUID(); setRequestId(activeRequestId);
    scrollToBottom();
    try {
      // hasImage فقط یک فلگ است — محتوای واقعی تصویر هرگز به بک‌اند فرستاده نمی‌شود
      // (رجوع کنید به کامنت‌های assistantApi.chat و routes/assistant.ts بک‌اند: مدل
      // فعلی امکان دیدن تصویر ندارد، پس بک‌اند صادقانه همین را می‌گوید، نه وانمود).
      const { reply, presentation, pendingAction, agentTrace, learnedOffline, execution, responseMode: answeredBy } = await assistantApi.chat(text, history, hadImage, conversationId, responseMode, activeRequestId);
      setMessages((prev) => [...prev, { id: nextId(), role: "assistant", text: reply, presentation, pendingAction, agentTrace, learnedOffline, execution, responseMode: answeredBy ?? responseMode, sourceQuestion: text }]);
      if (presentation && /(نمودار|کارت|نمایش بده|پاپ.?آپ)/i.test(text)) setActivePresentation(presentation);
    } catch (error: unknown) {
      const accessMessage = typeof error === "object" && error !== null && "response" in error
        ? ((error as { response?: { data?: { reply?: string; error?: string } } }).response?.data?.reply
          ?? (error as { response?: { data?: { reply?: string; error?: string } } }).response?.data?.error)
        : null;
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "assistant",
          text: accessMessage ?? "متأسفانه در حال حاضر امکان دریافت پاسخ وجود ندارد؛ لطفاً دوباره امتحان کنید.",
        },
      ]);
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  }

  async function submitFeedback(message: ChatMessage, rating: "helpful" | "incorrect") {
    if (!message.sourceQuestion || message.feedbackSent) return;
    const correction = rating === "incorrect"
      ? window.prompt("پاسخ درست یا نکته‌ای که باید سیستم یاد بگیرد را بنویسید. بازخورد Admin پس از تأیید Owner وارد حافظه می‌شود.") ?? undefined
      : undefined;
    if (rating === "incorrect" && !correction?.trim()) return;
    try {
      await assistantApi.feedback({ question: message.sourceQuestion, answer: message.text, rating, correction: correction?.trim() });
      setMessages((rows) => rows.map((row) => row.id === message.id ? { ...row, feedbackSent: true } : row));
    } catch {
      setMessages((rows) => [...rows, { id: nextId(), role: "assistant", text: "ثبت بازخورد انجام نشد؛ لطفاً دوباره تلاش کنید." }]);
    }
  }

  async function handlePendingAction(message: ChatMessage, action: "confirm" | "cancel") {
    if (!message.pendingAction || message.actionResolved || loading) return;
    setLoading(true);
    try {
      const result = action === "confirm"
        ? await assistantApi.confirmAction(message.pendingAction.id)
        : await assistantApi.cancelAction(message.pendingAction.id);
      setMessages((rows) => [
        ...rows.map((row) => row.id === message.id ? { ...row, actionResolved: true } : row),
        { id: nextId(), role: "assistant", text: result.reply },
      ]);
    } catch (error: unknown) {
      const apiMessage = typeof error === "object" && error !== null && "response" in error
        ? (error as { response?: { data?: { error?: string } } }).response?.data?.error
        : null;
      setMessages((rows) => [...rows, { id: nextId(), role: "assistant", text: apiMessage ?? "اجرای درخواست ممکن نشد؛ داده‌ها تغییر نکردند." }]);
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  }

  return (
    // کل ویجت (هم دکمه‌ی شناور، هم پنل) در یک CacheProvider با کشِ emotion بدون
    // stylis-plugin-rtl پیچیده شده — دقیقاً همان الگوی Sidebar.tsx. دو دلیل دارد:
    // ۱) پلاگین RTL این پروژه استایل inline‌ای که خودِ MUI برای ترنزیشن‌ها تزریق
    //    می‌کند (opacity در Fade) را دوباره میرور می‌کند و رویش overwrite می‌شود.
    // ۲) اگر فقط پنل داخل این کش بود ولی دکمه‌ی شناور بیرون از آن (در کشِ RTL عادی
    //    برنامه) می‌ماند، همان پلاگین مقدار ثابت «left» در sx دکمه را هم به «right»
    //    میرور می‌کرد و دکمه به‌جای گوشه‌ی چپ در گوشه‌ی راست ظاهر می‌شد (باگ واقعی
    //    که هنگام تست دیده شد). چون این زیردرخت دیگر RTL-mirror نمی‌شود، همه‌جا از
    //    «left»/«bottom» فیزیکی استفاده شده، نه inset-inline-*.
    <CacheProvider value={plainCache}>
      {/* حباب معرفی — فقط یک‌بار در هر نشست ورود، غیرمسدودکننده (نه Modal)، با یک
          کلیک روی هر جای صفحه یا خودکار بعد از چند ثانیه بسته می‌شود. */}
      {showHint && !open && (
        <Box
          onClick={() => setShowHint(false)}
          role="status"
          sx={{
            position: "fixed",
            bottom: { xs: FAB_OFFSET.xs + FAB_SIZE.xs + 14, sm: FAB_OFFSET.sm + FAB_SIZE.sm + 16 },
            left: FAB_OFFSET,
            zIndex: (theme) => theme.zIndex.modal - 1,
            maxWidth: 250,
            cursor: "pointer",
            animation: `${bubbleIn} .35s cubic-bezier(.2,.8,.2,1) both`,
            "@media (prefers-reduced-motion: reduce)": { animation: "none" },
          }}
        >
          <Box
            sx={{
              position: "relative",
              px: 2,
              py: 1.5,
              borderRadius: "14px",
              bgcolor: surface.glassStrong,
              backdropFilter: glassBlur,
              WebkitBackdropFilter: glassBlur,
              border: `1px solid ${surface.borderStrong}`,
              boxShadow: "0 10px 32px rgba(0,96,96,0.28), 0 2px 12px rgba(0,0,0,0.3)",
            }}
          >
            <Typography variant="body2" sx={{ lineHeight: 1.7, fontWeight: 600 }}>
              {HINT_TEXT}
            </Typography>
            {/* دنباله‌ی مثلثی رو به دکمه‌ی شناور، دقیقاً بالای مرکز آن */}
            <Box
              sx={{
                position: "absolute",
                bottom: -7,
                left: { xs: FAB_SIZE.xs / 2 - 7, sm: FAB_SIZE.sm / 2 - 7 },
                width: 14,
                height: 14,
                bgcolor: surface.glassStrong,
                borderInlineEnd: `1px solid ${surface.borderStrong}`,
                borderBlockEnd: `1px solid ${surface.borderStrong}`,
                transform: "rotate(45deg)",
              }}
            />
          </Box>
        </Box>
      )}

      {!open && <Tooltip title="دستیار هوشمند" placement="left">
        <IconButton
          onClick={handleOpen}
          aria-label="باز کردن دستیار هوشمند"
          sx={{
            position: "fixed",
            bottom: FAB_OFFSET,
            left: FAB_OFFSET,
            width: FAB_SIZE,
            height: FAB_SIZE,
            zIndex: (theme) => theme.zIndex.modal - 1,
            backgroundImage: `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})`,
            // A static brand glow avoids repainting the idle dashboard every frame.
            boxShadow: "0 4px 14px rgba(0,96,96,0.25)",
            border: `1px solid ${surface.borderStrong}`,
            "@media (prefers-reduced-motion: reduce)": { transition: "none" },
            transition: "transform .18s ease",
            "&:hover": {
              backgroundImage: `linear-gradient(135deg, ${brand.primaryLight}, ${brand.primary})`,
              transform: "scale(1.06)",
            },
          }}
        >
          <Box component="img" src={aiIcon} alt="" sx={{ width: { xs: 24, sm: 28 }, height: { xs: 24, sm: 28 }, objectFit: "contain" }} />
        </IconButton>
      </Tooltip>}

      {/* پنل — دقیقاً هم‌خانواده با Sidebar.tsx (Modal+Fade تمام‌ارتفاع از لبه‌ی
          صفحه)، با این تفاوت که سایدبار از «right: 0» باز می‌شود و این پنل، آینه‌ی
          آن، از «left: 0» — به همراه عرض تقریباً نصف صفحه به‌جای پاپ‌آور کوچک قبلی،
          تا مارک‌داون (جدول/لیست/بولد) پاسخ‌ها واقعاً جا برای نفس کشیدن داشته باشد. */}
      <Modal
          open={open}
          onClose={handleClose}
          closeAfterTransition
          keepMounted
          slots={{ backdrop: Backdrop }}
          slotProps={{ backdrop: { sx: { bgcolor: "rgba(5,5,8,0.4)" } } }}
        >
          <Fade in={open}>
            <Box
              sx={{
                position: "fixed",
                top: 0,
                left: 0,
                height: "100%",
                width: PANEL_WIDTH,
                maxWidth: PANEL_MAX_WIDTH,
                display: "flex",
                flexDirection: "column",
                bgcolor: surface.glassStrong,
                backdropFilter: glassBlur,
                WebkitBackdropFilter: glassBlur,
                borderInlineEnd: `1px solid ${surface.border}`,
                boxShadow: "8px 0 32px rgba(0,0,0,0.35)",
                outline: "none",
              }}
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  px: { xs: 2, sm: 3 },
                  py: 2,
                  borderBottom: `1px solid ${surface.border}`,
                  backgroundImage: "linear-gradient(135deg, rgba(0,96,96,0.18), transparent 65%)",
                  flexShrink: 0,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: "12px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundImage: `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})`,
                      boxShadow: "0 4px 16px rgba(0,96,96,0.36)",
                      flexShrink: 0,
                    }}
                  >
                    <Box component="img" src={aiIcon} alt="" sx={{ width: 22, height: 22, objectFit: "contain" }} />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle1" fontWeight={800} noWrap>
                      دستیار هوشمند Mindway
                    </Typography>
                    <Typography variant="caption" sx={{ color: brandGrey }} noWrap>
                      {!assistantStatus
                        ? "در حال بررسی اتصال مدل زبانی…"
                        : assistantStatus.languageModelAvailable
                          ? "مدل زبانی + موتور تحلیل قطعی"
                          : assistantStatus.languageModelReason === "forbidden"
                            ? "مجوز مدل زبانی رد شده؛ تحلیل محلی فعال است"
                            : assistantStatus.languageModelReason === "unauthorized"
                              ? "کلید مدل زبانی نامعتبر؛ تحلیل محلی فعال است"
                              : assistantStatus.languageModelReason === "rate-limited"
                                ? "سهمیه مدل زبانی محدود؛ تحلیل محلی فعال است"
                                : "حالت محلی؛ تحلیل داده فعال است"}
                    </Typography>
                  </Box>
                </Box>
                <IconButton
                  size="small"
                  onClick={handleClose}
                  aria-label="بستن دستیار هوشمند"
                  sx={{
                    bgcolor: surface.glassHover,
                    border: `1px solid ${surface.border}`,
                    flexShrink: 0,
                    "&:hover": { bgcolor: surface.borderStrong },
                  }}
                >
                  <X size={18} />
                </IconButton>
              </Box>

              <Box
                sx={{
                  px: { xs: 2, sm: 3 },
                  py: 1,
                  borderBottom: `1px solid ${surface.border}`,
                  bgcolor: "rgba(0, 96, 96, 0.045)",
                  flexShrink: 0,
                }}
              >
                <ResponseModeSelector mode={responseMode} onChange={setResponseMode} compact disabled={loading} />
                <ConversationPicker value={conversationId} onChange={(id) => void changeConversation(id)} disabled={loading} />
              </Box>

              <Box
                ref={listRef}
                sx={{
                  flex: "1 1 auto",
                  minHeight: 0,
                  overflowY: "auto",
                  px: { xs: 2, sm: 3.5 },
                  py: 2.5,
                  display: "flex",
                  flexDirection: "column",
                  gap: 1.5,
                }}
              >
                <Box sx={{ maxWidth: 760, width: "100%", mx: "auto", display: "flex", flexDirection: "column", gap: 1.5 }}>
                  {messages.map((m) => (
                    <MessageBubble key={m.id} message={m} onOpenPresentation={setActivePresentation} onFeedback={submitFeedback} onAction={handlePendingAction} />
                  ))}
                  {messages.length === 1 && !loading && (
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
                      {QUICK_PROMPTS.map((prompt) => (
                        <Chip
                          key={prompt}
                          label={prompt}
                          onClick={() => handleSend(prompt)}
                          variant="outlined"
                          sx={{ cursor: "pointer", "&:hover": { borderColor: brand.primaryLight, bgcolor: "rgba(0,96,96,.10)" } }}
                        />
                      ))}
                    </Box>
                  )}
                  {loading && <><TypingIndicator /><Typography role="status" variant="caption" color="text.secondary">{progressStage || "در حال پردازش…"}</Typography></>}
                </Box>
              </Box>

              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 0.75,
                  px: { xs: 2, sm: 3.5 },
                  py: 2,
                  borderTop: `1px solid ${surface.border}`,
                  flexShrink: 0,
                }}
              >
                {/* پیش‌نمایش تصویر پیوست‌شده — قبل از ارسال، با دکمه‌ی حذف */}
                {attachedImage && (
                  <Box sx={{ maxWidth: 760, width: "100%", mx: "auto" }}>
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 1,
                        p: 0.75,
                        borderRadius: "10px",
                        bgcolor: surface.glassHover,
                        border: `1px solid ${surface.border}`,
                      }}
                    >
                      <Box
                        component="img"
                        src={attachedImage.dataUrl}
                        alt=""
                        sx={{ width: 36, height: 36, borderRadius: "6px", objectFit: "cover", flexShrink: 0 }}
                      />
                      <Typography variant="caption" sx={{ maxWidth: 160 }} noWrap>
                        {attachedImage.name}
                      </Typography>
                      <IconButton size="small" onClick={removeAttachedImage} aria-label="حذف تصویر پیوست‌شده">
                        <CircleX size={16} />
                      </IconButton>
                    </Box>
                  </Box>
                )}
                <Box sx={{ maxWidth: 760, width: "100%", mx: "auto", display: "flex", alignItems: "flex-end", gap: 1 }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />
                  <Tooltip title="پیوست تصویر">
                    <IconButton
                      onClick={handleAttachClick}
                      aria-label="پیوست تصویر"
                      sx={{
                        flexShrink: 0,
                        width: 42,
                        height: 42,
                        color: attachedImage ? brand.primary : "text.secondary",
                        bgcolor: surface.glassHover,
                        border: `1px solid ${surface.border}`,
                        "&:hover": { color: "text.primary", bgcolor: surface.borderStrong },
                      }}
                    >
                      {attachedImage ? <ImagePlus size={18} /> : <Paperclip size={18} />}
                    </IconButton>
                  </Tooltip>
                  {speechSupported && (
                    <Tooltip title={listening ? "توقف ضبط صدا" : "ورودی صوتی"}>
                      <IconButton
                        onClick={toggleListening}
                        aria-label={listening ? "توقف ضبط صدا" : "شروع ورودی صوتی"}
                        sx={{
                          flexShrink: 0,
                          width: 42,
                          height: 42,
                          color: listening ? "#fff" : "text.secondary",
                          bgcolor: listening ? "#F87171" : surface.glassHover,
                          border: `1px solid ${listening ? "#F87171" : surface.border}`,
                          "&:hover": { bgcolor: listening ? "#EF5350" : surface.borderStrong },
                        }}
                      >
                        {listening ? <MicOff size={18} /> : <Mic size={18} />}
                      </IconButton>
                    </Tooltip>
                  )}
                  <TextField
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={listening ? "در حال شنیدن…" : "سوال خود را بپرسید…"}
                    size="small"
                    fullWidth
                    multiline
                    maxRows={6}
                    sx={{
                      "& .MuiOutlinedInput-root": {
                        borderRadius: "14px",
                        bgcolor: surface.glassHover,
                      },
                    }}
                  />
                  <IconButton
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && !attachedImage) || loading}
                    aria-label="ارسال پیام"
                    sx={{
                      flexShrink: 0,
                      width: 42,
                      height: 42,
                      backgroundImage: `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})`,
                      color: "#fff",
                      "&:hover": {
                        backgroundImage: `linear-gradient(135deg, ${brand.primaryLight}, ${brand.primary})`,
                      },
                      "&.Mui-disabled": {
                        backgroundImage: "none",
                        bgcolor: surface.glassHover,
                        color: "text.secondary",
                      },
                    }}
                  >
                    <Send size={17} />
                  </IconButton>
                </Box>
                <Typography
                  variant="caption"
                  sx={{ color: brandGrey, textAlign: "center", opacity: 0.85, maxWidth: 760, width: "100%", mx: "auto" }}
                >
                  Enter برای ارسال، Shift+Enter برای خط جدید
                </Typography>
              </Box>
            </Box>
          </Fade>
      </Modal>
      {activePresentation && (
        <Suspense fallback={null}>
          <GeneratedAnalysisModal
            open
            presentation={activePresentation}
            onClose={() => setActivePresentation(null)}
          />
        </Suspense>
      )}
    </CacheProvider>
  );
}
