import type { TshopSourceKey } from "../scripts/buildTshopData";

export interface RowSourceContract { title: string; headers: readonly string[]; numeric: readonly number[]; date: number | null; requiredValues: readonly number[] }
/** One-based positions from approved exports. File names never identify a report. */
export const ROW_SOURCE_CONTRACTS: Record<Exclude<TshopSourceKey, "pnlSummary">, RowSourceContract> = {
  sales: { title: "فروش یکپارچه", headers: ["نوع فاکتور", "مرکز فروش", "کارمند فروش", "نام مشتري", "کد مشتری", "موبابل", "شماره فاکتور", "تاریخ", "کد محصول", "نام محصول", "گروه کالا", "مقدار به واحد اصلی", "واحد سنجش", "مقدار", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "خالص فروش"], numeric: [12,14,15,16,17,18], date: 8, requiredValues: [1,8,14,18] },
  receivables: { title: "مانده مطالبات", headers: ["تفصیل", "کد مشتری", "نام مشتری", "گروهبندی مشتری", "بدهی مشتری", "شماره فاکتور", "روش تسویه", "noe", "تاریخ فاکتور", "مبلغ خالص فاکتور", "مبلغ پرداخت شده", "مانده پرداخت نشده", "سن بدهی فاکتور", "تاخیر وصول", "ویزیتور"], numeric: [5,10,11,12,13,14], date: 9, requiredValues: [9,10,12] },
  pnlDetail: { title: "سود و زیان تفصیلی", headers: ["نوع سند", "فروشگاه", "صندوقدار", "نام مشتري", "کد مشتری", "موبابل", "شماره فاکتور", "تاریخ", "کد محصول", "نام محصول", "واحد سنجش", "مقدار", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "مبلغ قابل پرداخت", "فروش خالص", "ب.ت.ک", "ب.ت.ک.ف", "سود ناویژه", "سهم از هزینه های ثابت", "سود ویژه"], numeric: [12,13,14,15,16,17,18,19,20,21,22], date: 8, requiredValues: [8,12,17,22] },
  club: { title: "باشگاه مشتریان", headers: ["نوع سند", "فروشگاه", "صندوقدار", "نام مشتري", "کد مشتری", "تاریخ تولد", "موبایل", "شماره فاکتور", "تاریخ", "کد محصول", "نام محصول", "مقدار به واحد اصلی", "واحد سنجش", "مقدار", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "مبلغ قابل پرداخت", "فروش خالص", "اعتبار دریافتی", "اعتبار مصرفی", "امتیاز دریافتی", "امتیاز مصرفی", "RecencyDay", "Frequency", "MonetaryValue", "Length"], numeric: [12,14,15,16,17,18,19,20,21,22,23,24,25,26,27], date: 9, requiredValues: [5,9,14,19] },
};
/** Approved P&L allocation export used by PL Dashboard.pbix (no mobile column).
 * A pinned prior schema still requires an explicit schema reset to migrate.
 */
export const PNL_DETAIL_ALLOCATION_CONTRACT: RowSourceContract = {
  title: "سود و زیان تفصیلی با سهم هزینه",
  headers: ["نوع سند", "فروشگاه", "صندوقدار", "نام مشتري", "کد مشتری", "شماره فاکتور", "تاریخ", "کد محصول", "نام محصول", "واحد سنجش", "مقدار", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "مبلغ قابل پرداخت", "فروش خالص", "ب.ت.ک", "ب.ت.ک.ف", "سود ناویژه", "درصد سهم از هزینه ها", "سهم از هزینه های ثابت", "سود ویژه"],
  numeric: [11,12,13,14,15,16,17,18,19,20,21,22], date: 7, requiredValues: [7,11,16,22],
};
export const TARGET_CONTRACTS: Record<string, RowSourceContract> = Object.fromEntries([
  ["تارگت ایکامرس", "کارمند فروش"], ["تارگت ویزیتور", "فروشگاه"], ["تارگت فروشگاه", "فروشگاه"], ["تارگت صندوق دار", "صندوق دار"],
].map(([title, entity]) => [title, { title, headers: [entity, "گروه کالا", "ماه", "تارگت", "اورتارگت", "سال"], numeric: [4,5,6], date: null, requiredValues: [1,3,4,6] }]));
export const CASHIER_TARGETS_WITH_BRANCH: RowSourceContract = {
  ...TARGET_CONTRACTS["تارگت صندوق دار"],
  headers: [...TARGET_CONTRACTS["تارگت صندوق دار"].headers, "شعبه"],
};
export const PNL_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export function normalizeSourceHeader(value: string): string {
  const normalized = value.replaceAll("ي", "ی").replaceAll("ك", "ک").replace(/[\u200c\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim();
  const aliases: Record<string, string> = { "موبابل": "موبایل", "صندوق دار": "صندوقدار", "تأخیر وصول": "تاخیر وصول" };
  return aliases[normalized] ?? normalized;
}
