import { AiProviderError, type AiProvider } from "./provider";

export type ProviderHealthReason =
  | "ok"
  | "not-configured"
  | "unauthorized"
  | "forbidden"
  | "unsupported-region"
  | "rate-limited"
  | "unavailable";

export interface ProviderHealth {
  available: boolean;
  reason: ProviderHealthReason;
  userMessage: string;
}

export function classifyProviderFailure(error: unknown): ProviderHealth {
  if (error instanceof AiProviderError) {
    if (error.status === 401) {
      return {
        available: false,
        reason: "unauthorized",
        userMessage: "کلید سرویس هوش مصنوعی معتبر نیست. کلید API را در تنظیمات محیط سرور بررسی یا جایگزین کنید.",
      };
    }
    if (error.upstreamCode === "unsupported_country_region_territory") {
      return {
        available: false,
        reason: "unsupported-region",
        userMessage: "OpenAI موقعیت اتصال این سرور را پشتیبانی نمی‌کند. محاسبات و ایجنت‌های محلی در دسترس‌اند.",
      };
    }
    if (error.status === 403) {
      return {
        available: false,
        reason: "forbidden",
        userMessage: "دسترسی کلید یا پروژه به سرویس هوش مصنوعی رد شده است. مجوزهای Provider و کلید API را بررسی کنید.",
      };
    }
    if (error.status === 429) {
      return {
        available: false,
        reason: "rate-limited",
        userMessage: "سهمیه یا محدودیت نرخ سرویس هوش مصنوعی پر شده است. کمی بعد دوباره تلاش کنید یا سهمیه Provider را بررسی کنید.",
      };
    }
  }

  return {
    available: false,
    reason: "unavailable",
    userMessage: "ارتباط با سرویس هوش مصنوعی برقرار نشد؛ موتور تحلیل قطعی همچنان فعال است.",
  };
}

/**
 * اتصال واقعی Provider را با یک پیام ثابت و بدون هیچ داده‌ی سازمانی می‌آزماید.
 * تنظیم بودن کلید به‌تنهایی نشانه‌ی قابل‌دسترس بودن مدل نیست.
 */
export async function probeProvider(provider: AiProvider): Promise<ProviderHealth> {
  try {
    const response = await provider.complete({
      messages: [{ role: "user", content: "Reply with exactly OK." }],
      temperature: 0,
      // مدل‌های reasoning بخشی از بودجه را برای reasoning مصرف می‌کنند؛ سقف بسیار
      // کوچک می‌تواند پاسخ 200 اما content خالی بدهد و health-check را کاذباً شکست دهد.
      maxTokens: 128,
    });
    if (!response.trim()) {
      return classifyProviderFailure(new Error("Empty provider response"));
    }
    return {
      available: true,
      reason: "ok",
      userMessage: "مدل زبانی در دسترس است.",
    };
  } catch (error) {
    return classifyProviderFailure(error);
  }
}
