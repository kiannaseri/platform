/**
 * تحلیل موجودی چندانباری — منطق خالص و بدون I/O تا قابل آزمون باشد.
 *
 * ورودی‌ها:
 *  - ردیف‌های موجودی هر انبار (از فایل «موجودی انبار.xlsx»)
 *  - تجمیع فروش ۹۰ روز اخیر هر کالا و هر کالا×مرکز فروش (از management.db)
 *
 * خروجی‌ها (پنج تحلیل):
 *  ۱. روزهای پوشش موجودی هر کالا  = موجودی ÷ میانگین فروش روزانه
 *  ۲. نقشه حرارتی انبار × گروه کالا (ارزش موجودی)
 *  ۳. رسوب: موجودی‌دار و بدون فروش در ۹۰ روز اخیر
 *  ۴. پیشنهاد جابه‌جایی: از انبار پرموجودی/مرکزی به انبار فروشگاهِ کمبوددار
 *  ۵. ABC: سهم فروش ۹۰ روز در برابر سهم ارزش موجودی
 *
 * مقدار موجودی باید با همان واحدِ ستون «مقدار» گزارش فروش باشد.
 */

export interface StockRow {
  warehouse: string;
  productCode: string;
  productName: string;
  productGroup: string;
  qty: number;
  /** ارزش ریالی به بهای تمام‌شده (اگر در فایل بود). */
  costValue: number | null;
  /** نام مرکز فروشی که این انبار به آن تعلق دارد (اختیاری؛ وگرنه از نام حدس زده می‌شود). */
  center: string | null;
}

export interface ProductSales {
  productCode: string;
  productName: string;
  productGroup: string;
  qty: number;
  amount: number;
  /** آخرین تاریخ فروش (هر زمان)، شمسی yyyy/mm/dd. */
  lastSaleDate: string | null;
  /** روزهای گذشته از آخرین فروش تا آخرین روز داده فروش. */
  daysSinceLastSale: number | null;
  /** میانگین قیمت فروش در کل سابقه (برای ارزش‌گذاری کالای بدون فروش اخیر). */
  lifetimePrice?: number;
}

export interface CenterSales { center: string; productCode: string; qty: number }

export interface StockInput {
  stock: StockRow[];
  products: ProductSales[];
  centerSales: CenterSales[];
  centers: string[];
  windowDays: number;
  /** "cost" فقط برای نقشی که اجازه دیدن بهای تمام‌شده را دارد. */
  valueBasis: "cost" | "sale";
}

export type CoverageStatus =
  | "بدون موجودی" | "نیاز به شارژ فوری" | "شارژ به‌زودی" | "موجودی مناسب"
  | "موجودی بالا" | "موجودی خیلی بالا" | "دپو (بیش از ۹۰ روز)" | "رسوب (بدون فروش)";

export const COVERAGE_ORDER: CoverageStatus[] = [
  "بدون موجودی", "نیاز به شارژ فوری", "شارژ به‌زودی", "موجودی مناسب",
  "موجودی بالا", "موجودی خیلی بالا", "دپو (بیش از ۹۰ روز)", "رسوب (بدون فروش)",
];

export function coverageStatus(qty: number, dailySales: number): { status: CoverageStatus; days: number | null } {
  if (qty <= 0) return { status: "بدون موجودی", days: 0 };
  if (dailySales <= 0) return { status: "رسوب (بدون فروش)", days: null };
  const days = qty / dailySales;
  if (days <= 7) return { status: "نیاز به شارژ فوری", days };
  if (days <= 15) return { status: "شارژ به‌زودی", days };
  if (days <= 30) return { status: "موجودی مناسب", days };
  if (days <= 60) return { status: "موجودی بالا", days };
  if (days <= 90) return { status: "موجودی خیلی بالا", days };
  return { status: "دپو (بیش از ۹۰ روز)", days };
}

const norm = (value: string) => value.replaceAll("ي", "ی").replaceAll("ك", "ک").replace(/[‌]/g, " ").replace(/\s+/g, " ").trim();
const STORE_WORDS = /^(فروشگاه|انبار|شعبه)\s+/;

/** انبار «انبار فروشگاه آرمیتاژ» یا «آرمیتاژ» ← مرکز «فروشگاه آرمیتاژ». */
export function matchCenter(warehouse: string, centers: string[], explicit: string | null, explicitColumn = false): string | null {
  if (explicit) {
    const wanted = norm(explicit);
    return centers.find((center) => norm(center) === wanted) ?? null;
  }
  // وقتی فایل ستون «مرکز فروش» دارد، خالی بودنش یعنی انبار مرکزی؛ حدس نمی‌زنیم.
  if (explicitColumn) return null;
  const w = norm(warehouse).replace(/^انبار\s+/, "");
  const core = (name: string) => norm(name).replace(STORE_WORDS, "").replace(STORE_WORDS, "");
  const candidates = centers.filter((center) => {
    const c = core(center);
    // فقط وقتی نام انبار نام مرکز را در خود دارد («انبار فروشگاه آرمیتاژ»)، نه برعکس («انبار مرکزی» ≠ «دفتر مرکزی …»).
    return c.length >= 3 && (core(w) === c || core(w).includes(c));
  });
  return candidates.length === 1 ? candidates[0] : null;
}

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

export function analyzeStock(input: StockInput) {
  const { stock, products, centerSales, centers, windowDays, valueBasis } = input;
  const productMap = new Map(products.map((p) => [p.productCode, p]));
  const centerSalesMap = new Map(centerSales.map((r) => [`${r.center}|${r.productCode}`, r.qty]));

  // قیمت واحد برای ارزش‌گذاری: بهای تمام‌شده (فقط اگر مجاز و موجود) یا میانگین قیمت فروش ۹۰ روز.
  const unitSalePrice = (code: string) => {
    const p = productMap.get(code);
    if (!p) return 0;
    return p.qty > 0 && p.amount > 0 ? p.amount / p.qty : p.lifetimePrice ?? 0;
  };
  const useCost = valueBasis === "cost" && stock.some((r) => r.costValue !== null);
  const valueOf = (row: StockRow) => (useCost && row.costValue !== null ? row.costValue : Math.max(0, row.qty) * unitSalePrice(row.productCode));
  const unpriced = new Set(stock.filter((r) => r.qty > 0 && valueOf(r) === 0).map((r) => r.productCode));

  const warehouses = [...new Set(stock.map((r) => r.warehouse))].sort();
  const explicitColumn = stock.some((r) => r.center);
  const warehouseCenter = new Map(warehouses.map((w) => [w, matchCenter(w, centers, stock.find((r) => r.warehouse === w && r.center)?.center ?? null, explicitColumn)]));

  // ---------- تجمیع کالا (همه انبارها)
  interface ProductStock { code: string; name: string; group: string; qty: number; value: number; warehouses: Map<string, { qty: number; value: number }> }
  const byProduct = new Map<string, ProductStock>();
  for (const row of stock) {
    const sales = productMap.get(row.productCode);
    const entry = byProduct.get(row.productCode) ?? {
      code: row.productCode, name: row.productName || sales?.productName || row.productCode,
      group: row.productGroup || sales?.productGroup || "بدون گروه", qty: 0, value: 0, warehouses: new Map(),
    };
    const value = valueOf(row);
    entry.qty += row.qty;
    entry.value += value;
    const w = entry.warehouses.get(row.warehouse) ?? { qty: 0, value: 0 };
    w.qty += row.qty; w.value += value;
    entry.warehouses.set(row.warehouse, w);
    byProduct.set(row.productCode, entry);
  }

  // ---------- ۱. روزهای پوشش
  const coverage = [...byProduct.values()].map((p) => {
    const sales = productMap.get(p.code);
    const daily = sales ? Math.max(0, sales.qty) / windowDays : 0;
    const { status, days } = coverageStatus(p.qty, daily);
    return { code: p.code, name: p.name, group: p.group, qty: p.qty, value: p.value, dailySales: round(daily, 2), days: days === null ? null : round(days), status };
  });
  // کالاهای پرفروشی که اصلاً در هیچ انباری نیستند هم «بدون موجودی»اند.
  for (const sales of products) {
    if (!byProduct.has(sales.productCode) && sales.qty > 0) {
      coverage.push({ code: sales.productCode, name: sales.productName, group: sales.productGroup || "بدون گروه", qty: 0, value: 0, dailySales: round(sales.qty / windowDays, 2), days: 0, status: "بدون موجودی" });
    }
  }
  const statusSummary = COVERAGE_ORDER.map((status) => {
    const rows = coverage.filter((r) => r.status === status);
    return { status, count: rows.length, value: rows.reduce((s, r) => s + r.value, 0) };
  });
  const runningOut = coverage.filter((r) => r.dailySales > 0 && r.days !== null && r.days <= 15)
    .sort((a, b) => (a.days! - b.days!) || b.dailySales - a.dailySales).slice(0, 25);
  const overstocked = coverage.filter((r) => r.status === "دپو (بیش از ۹۰ روز)" || r.status === "موجودی خیلی بالا")
    .sort((a, b) => b.value - a.value).slice(0, 25);

  // ---------- ۲. نقشه حرارتی انبار × گروه
  const groupTotals = new Map<string, number>();
  const cell = new Map<string, number>();
  for (const p of byProduct.values()) {
    for (const [w, v] of p.warehouses) {
      groupTotals.set(p.group, (groupTotals.get(p.group) ?? 0) + v.value);
      cell.set(`${w}|${p.group}`, (cell.get(`${w}|${p.group}`) ?? 0) + v.value);
    }
  }
  const topGroups = [...groupTotals.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const groups = topGroups.slice(0, 12);
  const otherGroups = new Set(topGroups.slice(12));
  if (otherGroups.size) groups.push("سایر گروه‌ها");
  const heatCells: Array<[number, number, number]> = [];
  warehouses.forEach((w, wi) => groups.forEach((g, gi) => {
    const value = g === "سایر گروه‌ها"
      ? [...otherGroups].reduce((s, og) => s + (cell.get(`${w}|${og}`) ?? 0), 0)
      : cell.get(`${w}|${g}`) ?? 0;
    heatCells.push([gi, wi, Math.round(value)]);
  }));
  const warehouseTotals = warehouses.map((w) => ({
    warehouse: w, center: warehouseCenter.get(w) ?? null,
    value: [...byProduct.values()].reduce((s, p) => s + (p.warehouses.get(w)?.value ?? 0), 0),
    qty: [...byProduct.values()].reduce((s, p) => s + (p.warehouses.get(w)?.qty ?? 0), 0),
    products: [...byProduct.values()].filter((p) => (p.warehouses.get(w)?.qty ?? 0) > 0).length,
  }));

  // ---------- ۳. رسوب
  const dead = [...byProduct.values()].filter((p) => p.qty > 0).map((p) => {
    const sales = productMap.get(p.code);
    return {
      code: p.code, name: p.name, group: p.group, qty: p.qty, value: p.value,
      lastSaleDate: sales?.lastSaleDate ?? null, daysSinceLastSale: sales?.daysSinceLastSale ?? null,
      warehouses: [...p.warehouses.entries()].filter(([, v]) => v.qty > 0).map(([w]) => w),
    };
  }).filter((p) => p.daysSinceLastSale === null || p.daysSinceLastSale >= 90)
    .sort((a, b) => b.value - a.value || b.qty - a.qty);

  // ---------- ۴. پیشنهاد جابه‌جایی (هدف: ۳۰ روز پوشش در هر فروشگاه)
  const TARGET_DAYS = 30, SHORT_DAYS = 7, EXCESS_DAYS = 60;
  const transfers: Array<{ code: string; name: string; from: string; to: string; qty: number; value: number; fromDays: number | null; toDays: number; reason: string }> = [];
  for (const p of byProduct.values()) {
    const locations = warehouses.map((w) => {
      const center = warehouseCenter.get(w) ?? null;
      const qty = p.warehouses.get(w)?.qty ?? 0;
      const daily = center ? (centerSalesMap.get(`${center}|${p.code}`) ?? 0) / windowDays : 0;
      return { w, center, qty, daily, days: center && daily > 0 ? qty / daily : null };
    });
    const short = locations.filter((l) => l.center && l.daily > 0 && (l.days ?? 0) < SHORT_DAYS)
      .map((l) => ({ ...l, need: Math.ceil(TARGET_DAYS * l.daily - l.qty) })).filter((l) => l.need > 0)
      .sort((a, b) => b.daily - a.daily);
    if (!short.length) continue;
    // منبع: اول انبارهای مرکزی (بدون مرکز فروش)، بعد فروشگاه‌های با پوشش بیش از ۶۰ روز.
    const sources = locations.filter((l) => l.qty > 0 && (!l.center || (l.days === null ? l.daily === 0 : l.days > EXCESS_DAYS)))
      .map((l) => ({ ...l, spare: Math.floor(l.center ? l.qty - TARGET_DAYS * l.daily : l.qty) }))
      .filter((l) => l.spare > 0)
      .sort((a, b) => Number(Boolean(a.center)) - Number(Boolean(b.center)) || b.spare - a.spare);
    const unitValue = p.qty > 0 ? p.value / p.qty : 0;
    for (const target of short) {
      let need = target.need;
      for (const source of sources) {
        if (need <= 0) break;
        if (source.spare <= 0 || source.w === target.w) continue;
        const qty = Math.min(need, source.spare);
        source.spare -= qty; need -= qty;
        transfers.push({
          code: p.code, name: p.name, from: source.w, to: target.w, qty, value: qty * unitValue,
          fromDays: source.days === null ? null : round(source.days), toDays: round(target.days ?? 0),
          reason: target.qty <= 0 ? "در مقصد تمام شده و فروش دارد" : `پوشش مقصد ${round(target.days ?? 0)} روز`,
        });
      }
    }
  }
  transfers.sort((a, b) => b.value - a.value || b.qty - a.qty);

  // ---------- ۵. ABC
  const ranked = products.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  const totalSales = ranked.reduce((s, p) => s + p.amount, 0);
  let cumulative = 0;
  const classOf = new Map<string, "A" | "B" | "C">();
  const pareto = ranked.map((p) => {
    const before = cumulative;
    cumulative += p.amount;
    const cls = before / totalSales < 0.8 ? "A" : before / totalSales < 0.95 ? "B" : "C";
    classOf.set(p.productCode, cls);
    return { code: p.productCode, name: p.productName, amount: p.amount, cumulativePct: round((cumulative / totalSales) * 100, 1), cls };
  });
  const totalStockValue = [...byProduct.values()].reduce((s, p) => s + p.value, 0);
  const abcClasses = (["A", "B", "C", "N"] as const).map((cls) => {
    const label = cls === "N" ? "بدون فروش" : cls;
    const sales = cls === "N" ? 0 : ranked.filter((p) => classOf.get(p.productCode) === cls).reduce((s, p) => s + p.amount, 0);
    const stockProducts = [...byProduct.values()].filter((p) => (cls === "N" ? !classOf.has(p.code) : classOf.get(p.code) === cls));
    const stockValue = stockProducts.reduce((s, p) => s + p.value, 0);
    return {
      cls: label,
      productCount: cls === "N" ? stockProducts.filter((p) => p.qty > 0).length : ranked.filter((p) => classOf.get(p.productCode) === cls).length,
      salesShare: totalSales ? round((sales / totalSales) * 100) : 0,
      stockValue, stockShare: totalStockValue ? round((stockValue / totalStockValue) * 100) : 0,
    };
  });

  return {
    valueBasis: useCost ? "cost" as const : "sale" as const,
    unpricedProducts: unpriced.size,
    summary: {
      warehouses: warehouses.length,
      products: [...byProduct.values()].filter((p) => p.qty > 0).length,
      totalQty: [...byProduct.values()].reduce((s, p) => s + Math.max(0, p.qty), 0),
      totalValue: totalStockValue,
      deadValue: dead.reduce((s, p) => s + p.value, 0),
      deadCount: dead.length,
      runningOutCount: coverage.filter((r) => r.dailySales > 0 && r.days !== null && r.days <= 7).length,
      overstockValue: coverage.filter((r) => r.status === "دپو (بیش از ۹۰ روز)").reduce((s, r) => s + r.value, 0),
      transferCount: transfers.length,
      transferValue: transfers.reduce((s, t) => s + t.value, 0),
    },
    warehouses: warehouseTotals,
    coverage: { statusSummary, runningOut, overstocked },
    heatmap: { warehouses, groups, cells: heatCells },
    dead: dead.slice(0, 100),
    transfers: transfers.slice(0, 60),
    abc: { classes: abcClasses, pareto: pareto.slice(0, 40), productCount: ranked.length },
  };
}

export type StockAnalysis = ReturnType<typeof analyzeStock>;
