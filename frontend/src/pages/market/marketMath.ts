import { categories, channels, type Category, type Channel, type Currency, type MarketProduct } from "./marketData";

export const currencyLabel: Record<Currency, string> = { IRT: "تومان", GBP: "پوند" };
export function pricePerWeight(product: Pick<MarketProduct, "price" | "grams">, grams: number) {
  return product.price && product.grams > 0 ? product.price.amount * grams / product.grams : null;
}
export function pricePerBag(product: Pick<MarketProduct, "price" | "bags">) {
  return product.price && product.bags && product.bags > 0 ? product.price.amount / product.bags : null;
}

export function normalizeMarketText(value: string) {
  return value.toLocaleLowerCase("fa").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c-]+/g, "");
}

export function median(values: readonly number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function percentageDelta(value: number, baseline: number | null) {
  return baseline !== null && baseline > 0 ? 100 * (value - baseline) / baseline : null;
}

export function parseNumber(value: string) {
  const clean = value.trim().replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[,٬]/g, "").replace("٫", ".");
  return /^\d+(?:\.\d+)?$/.test(clean) ? Number(clean) : NaN;
}

export function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function channelFor(url: string): Channel {
  const host = new URL(url).hostname;
  if (host === "torob.com" || host.endsWith(".torob.com")) return "torob";
  if (host === "digikala.com" || host.endsWith(".digikala.com")) return "digikala";
  return "retailer";
}

export interface ObservationInput {
  brand: string;
  name: string;
  category: Category;
  grams: string;
  bags?: string;
  price: string;
  source: string;
  date: string;
  origin: string;
  ingredients: string;
  package: string;
  rating: string;
  count: string;
  kind: "offer" | "from";
}

export function makeObservation(input: ObservationInput, id: string): MarketProduct {
  const brand = input.brand.trim().slice(0, 80);
  const name = input.name.trim().slice(0, 120);
  const source = safeUrl(input.source);
  const grams = input.grams.trim() ? parseNumber(input.grams) : 0;
  const bags = input.bags?.trim() ? parseNumber(input.bags) : undefined;
  const amount = parseNumber(input.price);
  const score = parseNumber(input.rating);
  const count = parseNumber(input.count);
  const date = input.date;
  if (!brand || !name || !Object.hasOwn(categories, input.category) || !source
    || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error("نام برند، نام محصول، تاریخ معتبر و نشانی HTTPS منبع را وارد کنید.");
  }
  if (!Number.isFinite(grams) || (input.grams.trim() && (grams < 1 || grams > 100000))
    || (bags !== undefined && (!Number.isSafeInteger(bags) || bags < 1 || bags > 10000)) || (!grams && bags === undefined)
    || (!grams && !["herbal-bag", "teabag"].includes(input.category))
    || !Number.isSafeInteger(amount) || amount < 1 || amount > 1e10) {
    throw new Error("وزن معتبر یا برای گروه کیسه‌ای تعداد کیسه را وارد کنید. قیمت بسته باید عدد صحیح مثبت به تومان باشد.");
  }
  const hasRating = Boolean(input.rating.trim() || input.count.trim());
  if (hasRating && (!(score >= 0 && score <= 5) || !Number.isSafeInteger(count) || count < 1)) {
    throw new Error("برای ثبت نظر خریداران، امتیاز از ۵ و تعداد امتیازها را وارد کنید.");
  }
  const channel = channelFor(source);
  return {
    id, brand, name, category: input.category, grams, bags, market: "IR", channel, personal: true,
    price: { amount, currency: "IRT", kind: input.kind === "from" ? "from" : "offer" },
    rating: hasRating ? { score, count } : undefined,
    origin: input.origin.trim().slice(0, 130) || undefined,
    ingredients: input.ingredients.trim().slice(0, 250) || undefined,
    package: input.package.trim().slice(0, 120) || undefined,
    source: { title: channels[channel], url: source, date, note: "مشاهدهٔ ثبت‌شده توسط کاربر" },
  };
}

export function loadObservations(storageKey: string): MarketProduct[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 150).flatMap((row) => {
      try {
        return [makeObservation(row.input, String(row.id))];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function toMarketCsv(rows: readonly MarketProduct[]) {
  const cell = (value: string | number) => {
    const raw = String(value);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) && typeof value === "string" ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return "\ufeff" + [
    ["برند", "محصول", "گروه", "فروشنده", "وزن گرم", "تعداد کیسه", "قیمت بسته", "نوع مشاهده", "ارز", "قیمت هر کیلو", "قیمت هر کیسه", "امتیاز خریداران", "تعداد امتیاز", "مواد اولیه", "مبدأ اعلام‌شده", "تاریخ", "منبع"],
    ...rows.map((row) => [row.brand, row.name, categories[row.category], row.seller ?? channels[row.channel], row.grams || "", row.bags ?? "", row.price?.amount ?? "",
      row.price?.kind === "from" ? "کف عرضه" : row.price ? "پیشنهاد" : "",
      row.price ? currencyLabel[row.price.currency] : "", pricePerWeight(row, 1000) ?? "", pricePerBag(row) ?? "", row.rating?.score ?? "", row.rating?.count ?? "",
      row.ingredients ?? "", row.origin ?? "", row.source.date, row.source.url]),
  ].map((row) => row.map(cell).join(",")).join("\r\n");
}

export function procurementCost(values: { weight: number; usdKg: number; fx: number; extra: number; margin: number; sales: number }) {
  const { weight, usdKg, fx, extra, margin, sales } = values;
  if (!(weight >= 1 && weight <= 100000) || !(usdKg > 0) || !(fx > 0) || !(extra >= 0) || !(margin >= 0 && margin < 100)) return null;
  if (![weight, usdKg, fx, extra, margin].every(Number.isFinite)) return null;
  const material = weight * usdKg * fx / 1000;
  const cost = material + extra;
  return { material, cost, floor: cost / (1 - margin / 100), grossMargin: sales > 0 && Number.isFinite(sales) ? (sales - cost) / sales * 100 : null };
}
