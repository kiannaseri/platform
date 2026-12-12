export type SalesPersonRole = "visitor" | "cashier" | "channel" | "other";

const VISITOR_TOKENS = ["امیرعلی فیصل", "امیر محمد کمال روحانی", "امیر روحانی", "سحر فنائی", "علیرضا ابراهیمی نصر آبادی"];
const CASHIER_TOKENS = ["فریال قربانی", "کیانا شایان", "مهرجویان", "زهرا زروندی", "فاطمه فروقی", "فائزه قرقچیان", "ماکان محمدجو"];
const CHANNEL_TOKENS = ["مهلا خمر", "حسام فتحعلیان", "امیر حسین فیصل"];

function canonicalText(value: string): string {
  return value
    .replaceAll("ي", "ی")
    .replaceAll("ك", "ک")
    .replace(/[\u200c\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSalesCenter(value: string): string {
  const normalized = canonicalText(value);
  if (normalized.toLocaleLowerCase("en-US") === "retail") return "ریتیل";
  return normalized;
}

export function classifySalesPerson(value: string): SalesPersonRole {
  const normalized = canonicalText(value);
  if (VISITOR_TOKENS.some((token) => normalized.includes(token))) return "visitor";
  if (CASHIER_TOKENS.some((token) => normalized.includes(token))) return "cashier";
  if (CHANNEL_TOKENS.some((token) => normalized.includes(token))) return "channel";
  return "other";
}

export function displayPersonName(value: string): string {
  return canonicalText(value).replace(/-(پرسنل|سهامدار)$/u, "").trim();
}

export function weightedAverage(points: { value: number; weight: number }[]): number | null {
  const valid = points.filter((point) => Number.isFinite(point.value) && Number.isFinite(point.weight) && point.weight > 0);
  const weight = valid.reduce((sum, point) => sum + point.weight, 0);
  if (weight === 0) return null;
  return valid.reduce((sum, point) => sum + point.value * point.weight, 0) / weight;
}

export function growthPct(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function repeatPurchaseRatePct(invoiceCountByCustomer: ReadonlyMap<string, number>): number | null {
  if (invoiceCountByCustomer.size === 0) return null;
  let repeatCustomers = 0;
  for (const count of invoiceCountByCustomer.values()) if (count >= 2) repeatCustomers += 1;
  return (repeatCustomers / invoiceCountByCustomer.size) * 100;
}

export function newCustomerGrowthPct(currentNewCustomers: number, previousNewCustomers: number): number | null {
  return growthPct(currentNewCustomers, previousNewCustomers);
}
