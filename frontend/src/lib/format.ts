const faInteger = new Intl.NumberFormat("fa-IR", {
  useGrouping: true,
  maximumFractionDigits: 0,
});

const faPercent = new Intl.NumberFormat("fa-IR", {
  useGrouping: true,
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatExactNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return faInteger.format(n);
}

export function formatInt(n: number | null | undefined): string {
  return formatExactNumber(n);
}

export function formatRial(n: number | null | undefined): string {
  const value = formatExactNumber(n);
  return value === "—" ? value : `${value} ریال`;
}

export function formatCompactRial(n: number | null | undefined): string {
  // نام تابع برای سازگاری با مصرف‌کننده‌های قدیمی حفظ شده است؛ خروجی عمداً
  // دیگر compact نیست تا هیچ رقم واقعی در گزارش مدیریتی پنهان یا گرد نشود.
  return formatRial(n);
}

export function formatPercent(n: number | null | undefined): string {
  const value = n === null || n === undefined || !Number.isFinite(n) ? "—" : faPercent.format(n);
  return value === "—" ? value : `${value}٪`;
}
