export type HorecaCustomerStatus = "فعال" | "غیرفعال" | "پایان کار";
export type LoyaltyTier = "Bronze Tea" | "Silver Tea" | "Golden Tea";
export type TargetStatus = "عقب‌مانده" | "محقق‌شده" | "بیش‌ازهدف";

const HORECA_END_CUSTOMER_NAMES = [
  "آقا اورادی", "آقای اسدی (لیپار)", "آقای ایزانلو(دن)",
  "آقای حبیبی ( باقلوا هزار و یک )", "آقای حجازی", "آقای شفاعی - کافه ایونت",
  "آقای عباسی (مومنتو)", "آقای عباسیان (تولیکا)", "آقای عظیمی", "آقای فرزاد (سون تین)",
  "آقای فرزاد پور (اسپیرینگ)", "آقای قاسمی(ارتان لایف)", "آقای قلمزنی(کلدی)",
  "آقای قومیان (هتل مدائن)", "آقای مبین ( کافه نیوان )", "آقای محمد (باشگاه)",
  "آقای معصومی (دنیا)", "آقای میرزایی(باراکودا)", "آقای ناصری (پیرامید)",
  "آقای نعیمی (وینی کافه)", "آقای یزدان خواه (کافه گلبهار)", "آقای یزدی (یو)",
  "اقای امید (لمون گاردن)", "آقای پژوهش", "اقای حبیب (کاریزما)",
  "اقای حسینی ( کافه آریو )", "اقای حسینی (شرکت آذین قوطی)",
  "اقای خانی (هتل شایستگان)", "اقای رستم (سیکس)", "اقای مروی ( کافه شبدیز )",
  "اقای مومن زاده ( کافه مت )", "اقای ناصری (کافه پستو )", "اقای نامدار (پرواز)",
  "اقای هاشمی (میز)", "حامد عباس زاده", "خانم علی اکبری (هشت)",
  "خانم مستوفی - کافه سولو لانژ", "شرکت گروه رایا نگین دیبا", "صادق کریمی افشار",
  "عرفان فرشته پور ( کافه مونو )",
] as const;

export function canonicalInsightText(value: string): string {
  return value
    .replaceAll("ي", "ی")
    .replaceAll("ك", "ک")
    .replaceAll("آ", "ا")
    .replace(/[\u200c\u200f\u202a-\u202e]/g, "")
    .replace(/\s*([()\-])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("fa-IR");
}

const HORECA_END_CUSTOMERS = new Set(HORECA_END_CUSTOMER_NAMES.map(canonicalInsightText));

export function classifyHorecaStatus(customerName: string, daysSinceLastPurchase: number): HorecaCustomerStatus {
  if (HORECA_END_CUSTOMERS.has(canonicalInsightText(customerName))) return "پایان کار";
  return daysSinceLastPurchase > 60 ? "غیرفعال" : "فعال";
}

export function loyaltyTier(pointsEarned: number): LoyaltyTier {
  if (pointsEarned >= 2_000) return "Golden Tea";
  if (pointsEarned >= 500) return "Silver Tea";
  return "Bronze Tea";
}

export interface LrfmValue {
  recencyDays: number;
  frequency: number;
  monetary: number;
  lengthDays: number;
}

export interface LrfmThresholds {
  recency: [number, number, number, number];
  frequency: [number, number, number, number];
  monetary: [number, number, number, number];
  length: [number, number, number, number];
}

function highScore(value: number, thresholds: readonly number[]): number {
  return 1 + thresholds.reduce((score, threshold) => score + Number(value > threshold), 0);
}

function lowScore(value: number, thresholds: readonly number[]): number {
  return 5 - thresholds.reduce((score, threshold) => score + Number(value > threshold), 0);
}

function lrfmSegment(l: number, r: number, f: number, m: number, total: number): string {
  if (total >= 17 && r >= 4 && f >= 4) return "قهرمانان";
  if (total >= 14 && f >= 3) return "وفاداران";
  if (r >= 4 && l <= 2) return "تازه‌واردها";
  if (r <= 2 && (f >= 3 || m >= 3)) return "در معرض ریزش";
  if (r <= 2) return "خوابیده";
  return "در حال رشد";
}

export function scoreLrfm(value: LrfmValue, thresholds: LrfmThresholds) {
  const l = highScore(value.lengthDays, thresholds.length);
  const r = lowScore(value.recencyDays, thresholds.recency);
  const f = highScore(value.frequency, thresholds.frequency);
  const m = highScore(value.monetary, thresholds.monetary);
  const total = l + r + f + m;
  return { l, r, f, m, total, segment: lrfmSegment(l, r, f, m, total) };
}

export function debtAgeBucket(days: number): string {
  if (days <= 15) return "تا ۱۵ روز";
  if (days <= 30) return "۱۶ تا ۳۰ روز";
  if (days <= 60) return "۳۱ تا ۶۰ روز";
  if (days <= 90) return "۶۱ تا ۹۰ روز";
  return "بیش از ۹۰ روز";
}

export function targetAttainmentStatus(actual: number, target: number, overTarget: number): TargetStatus {
  if (actual >= overTarget && overTarget > 0) return "بیش‌ازهدف";
  if (actual >= target && target > 0) return "محقق‌شده";
  return "عقب‌مانده";
}

export function basketPairKey(first: string, second: string): string {
  return [first, second].map(canonicalInsightText).sort((a, b) => a.localeCompare(b, "fa")).join("||");
}
