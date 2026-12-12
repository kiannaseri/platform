import { useEffect, useState } from "react";
import { assistantApi } from "../../lib/api/assistantApi";
export function useChatProgress(requestId: string | null, loading: boolean) {
  const [stage, setStage] = useState("");
  useEffect(() => {
    if (!loading || !requestId) return;
    let stopped = false; let timer: ReturnType<typeof setTimeout>;
    setStage("در حال ارسال سؤال…");
    const poll = async () => { try { const value = await assistantApi.progress(requestId); if (!stopped) setStage(value.stage); if (value.done) return; } catch { if (!stopped) setStage("در انتظار پاسخ؛ محاسبه در سرور ادامه دارد…"); } if (!stopped) timer = setTimeout(() => void poll(), 2500); };
    timer = setTimeout(() => void poll(), 800);
    return () => { stopped = true; clearTimeout(timer); };
  }, [requestId, loading]);
  return loading ? stage : "";
}
