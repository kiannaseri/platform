import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { config } from "../config";
import { getDb, managementDataAvailable } from "../db";
import { jalaliStrToJdn } from "../lib/jalali";
import { readCompatibleWorkbook } from "../services/workbookCompatibility";
import type { CenterSales, ProductSales, StockRow } from "./stockAnalysis";

/** فایل موجودی کنار سایر منابع (STORAGE_ROOT/sources) نگه داشته می‌شود. */
export const STOCK_FILE_NAME = "موجودی انبار.xlsx";
export const stockFilePath = () => path.join(config.dataDir, STOCK_FILE_NAME);
export const SALES_WINDOW_DAYS = 90;

/** نام ستون‌ها در خروجی راهکاران یکسان نیست؛ هر ستون چند نام قابل‌قبول دارد. */
export const STOCK_COLUMNS = {
  warehouse: { required: true, names: ["انبار", "نام انبار", "شرح انبار", "انبار کالا"] },
  productCode: { required: true, names: ["کد کالا", "کد محصول", "کد"] },
  productName: { required: false, names: ["نام کالا", "نام محصول", "شرح کالا"] },
  productGroup: { required: false, names: ["گروه کالا", "گروه محصول"] },
  qty: { required: true, names: ["موجودی", "مقدار موجودی", "موجودی پایان دوره", "مانده مقدار", "مانده", "موجودی قابل فروش", "تعداد"] },
  unitCost: { required: false, names: ["بهای واحد", "بهای تمام شده واحد", "فی", "نرخ", "قیمت واحد"] },
  value: { required: false, names: ["ارزش موجودی", "مبلغ موجودی", "بهای تمام شده", "مانده مبلغ", "مبلغ"] },
  center: { required: false, names: ["مرکز فروش", "فروشگاه"] },
} as const;
type ColumnKey = keyof typeof STOCK_COLUMNS;

const norm = (value: unknown) => String(value ?? "").replaceAll("ي", "ی").replaceAll("ك", "ک")
  .replace(/[‌‎‏‪-‮]/g, " ").replace(/\s+/g, " ").trim();
const faDigits = (value: string) => value.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

function cellValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ("result" in value) return value.result ?? null;
  if ("text" in value) return value.text;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  return String(value);
}
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = faDigits(norm(value)).replace(/[٬,]/g, "").replace("٫", ".").replace(/^\((.*)\)$/, "-$1");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface ParsedStock { rows: StockRow[]; sheet: string; sample: boolean; warnings: string[] }

/** اولین شیتی که ستون‌های الزامی را دارد خوانده می‌شود (سطر سرستون تا ۱۰ سطر اول). */
export async function parseStockWorkbook(input: Buffer | string): Promise<ParsedStock> {
  const workbook = await readCompatibleWorkbook(input);
  const sample = workbook.worksheets.some((sheet) => norm(sheet.name) === "نمونه");
  const problems: string[] = [];
  for (const sheet of workbook.worksheets) {
    for (let headerRow = 1; headerRow <= Math.min(10, sheet.rowCount); headerRow += 1) {
      const row = sheet.getRow(headerRow);
      const headers = new Map<string, number>();
      row.eachCell((cell, column) => { const h = norm(cellValue(cell.value)); if (h && !headers.has(h)) headers.set(h, column); });
      const columns: Partial<Record<ColumnKey, number>> = {};
      for (const [key, spec] of Object.entries(STOCK_COLUMNS) as Array<[ColumnKey, (typeof STOCK_COLUMNS)[ColumnKey]]>) {
        const found = spec.names.map((name) => headers.get(norm(name))).find((c) => c !== undefined);
        if (found !== undefined) columns[key] = found;
      }
      const missing = (Object.entries(STOCK_COLUMNS) as Array<[ColumnKey, { required: boolean; names: readonly string[] }]>)
        .filter(([key, spec]) => spec.required && columns[key] === undefined).map(([, spec]) => spec.names[0]);
      if (missing.length) { if (headers.size >= 3) problems.push(`شیت «${sheet.name}»: ستون ${missing.join("، ")} پیدا نشد`); continue; }
      const rows: StockRow[] = [];
      const warnings: string[] = [];
      let skipped = 0;
      for (let r = headerRow + 1; r <= sheet.rowCount; r += 1) {
        const line = sheet.getRow(r);
        const get = (key: ColumnKey) => (columns[key] ? cellValue(line.getCell(columns[key]!).value) : null);
        const warehouse = norm(get("warehouse"));
        const productCode = norm(faDigits(norm(get("productCode"))));
        const qty = toNumber(get("qty"));
        if (!warehouse && !productCode) continue;
        if (!warehouse || !productCode || qty === null) { skipped += 1; continue; }
        if (/^(جمع|مجموع|کل)\b/.test(warehouse)) continue;
        const value = toNumber(get("value"));
        const unitCost = toNumber(get("unitCost"));
        rows.push({
          warehouse, productCode, qty,
          productName: norm(get("productName")), productGroup: norm(get("productGroup")),
          costValue: value !== null ? value : unitCost !== null ? unitCost * qty : null,
          center: norm(get("center")) || null,
        });
      }
      if (skipped) warnings.push(`${skipped} ردیف به‌خاطر نداشتن انبار، کد کالا یا موجودی عددی کنار گذاشته شد.`);
      if (!rows.length) { problems.push(`شیت «${sheet.name}» ردیف معتبری ندارد`); continue; }
      return { rows, sheet: sheet.name, sample, warnings };
    }
  }
  const expected = (Object.values(STOCK_COLUMNS) as Array<{ required: boolean; names: readonly string[] }>).filter((s) => s.required).map((s) => `«${s.names[0]}»`).join("، ");
  throw new Error(`فایل موجودی معتبر نیست. ستون‌های الزامی ${expected} لازم است.${problems.length ? " " + problems.join("؛ ") : ""}`);
}

let cache: { mtimeMs: number; parsed: ParsedStock } | null = null;
export async function loadStock(): Promise<(ParsedStock & { updatedAt: string }) | null> {
  const file = stockFilePath();
  if (!fs.existsSync(file)) return null;
  const { mtimeMs, mtime } = fs.statSync(file);
  if (!cache || cache.mtimeMs !== mtimeMs) cache = { mtimeMs, parsed: await parseStockWorkbook(file) };
  return { ...cache.parsed, updatedAt: mtime.toISOString() };
}

/** ذخیره اتمیک پس از اعتبارسنجی؛ فایل قبلی به‌عنوان .previous نگه داشته می‌شود. */
export async function saveStockWorkbook(buffer: Buffer): Promise<ParsedStock> {
  const parsed = await parseStockWorkbook(buffer);
  const file = stockFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, buffer);
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.previous`);
  fs.renameSync(temporary, file);
  cache = null;
  return parsed;
}

export interface SalesContext { products: ProductSales[]; centerSales: CenterSales[]; centers: string[]; salesUntil: string | null; salesFrom: string | null }

/** فروش ۹۰ روز آخرِ داده (نه ۹۰ روز تقویمی تا امروز) تا داده قدیمی‌تر سرعت فروش را صفر نشان ندهد. */
export function loadSalesContext(windowDays = SALES_WINDOW_DAYS): SalesContext {
  if (!managementDataAvailable()) return { products: [], centerSales: [], centers: [], salesUntil: null, salesFrom: null };
  const db = getDb("management.db");
  const maxDate = (db.prepare("SELECT MAX(invoice_date_jalali) AS d FROM sales_lines").get() as { d: string | null }).d;
  if (!maxDate) return { products: [], centerSales: [], centers: [], salesUntil: null, salesFrom: null };
  const maxJdn = jalaliStrToJdn(maxDate) ?? 0;
  const dates = (db.prepare("SELECT DISTINCT invoice_date_jalali AS d FROM sales_lines").all() as Array<{ d: string }>).map((r) => r.d);
  const inWindow = dates.filter((d) => { const j = jalaliStrToJdn(d); return j !== null && maxJdn - j < windowDays; });
  const fromDate = inWindow.sort()[0] ?? maxDate;
  const products = (db.prepare(`
    SELECT product_code AS code, MAX(product_name) AS name, MAX(product_group) AS grp,
      SUM(CASE WHEN invoice_date_jalali >= @from THEN qty ELSE 0 END) AS qty,
      SUM(CASE WHEN invoice_date_jalali >= @from THEN net_amount ELSE 0 END) AS amount,
      MAX(CASE WHEN qty > 0 AND net_amount > 0 THEN invoice_date_jalali END) AS lastSale,
      SUM(CASE WHEN qty > 0 AND net_amount > 0 THEN net_amount ELSE 0 END) / NULLIF(SUM(CASE WHEN qty > 0 AND net_amount > 0 THEN qty ELSE 0 END), 0) AS lifetimePrice
    FROM sales_lines WHERE TRIM(COALESCE(product_code,'')) <> '' GROUP BY product_code`).all({ from: fromDate }) as
    Array<{ code: string; name: string; grp: string | null; qty: number; amount: number; lastSale: string | null; lifetimePrice: number | null }>)
    .map((r) => {
      const lastJdn = r.lastSale ? jalaliStrToJdn(r.lastSale) : null;
      return { productCode: norm(r.code), productName: r.name, productGroup: r.grp ?? "", qty: r.qty, amount: r.amount,
        lastSaleDate: r.lastSale, daysSinceLastSale: lastJdn === null ? null : maxJdn - lastJdn, lifetimePrice: r.lifetimePrice ?? 0 };
    });
  const centerSales = (db.prepare(`SELECT center, product_code AS code, SUM(qty) AS qty FROM sales_lines
    WHERE invoice_date_jalali >= @from AND TRIM(COALESCE(product_code,'')) <> '' GROUP BY center, product_code`).all({ from: fromDate }) as
    Array<{ center: string; code: string; qty: number }>).map((r) => ({ center: r.center, productCode: norm(r.code), qty: r.qty }));
  const centers = (db.prepare("SELECT DISTINCT center FROM sales_lines WHERE TRIM(COALESCE(center,'')) <> ''").all() as Array<{ center: string }>).map((r) => r.center);
  return { products, centerSales, centers, salesUntil: maxDate, salesFrom: fromDate };
}

/** قالب خالی برای کاربر/ربات راهکاران. */
export async function stockTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("موجودی انبار", { views: [{ rightToLeft: true }] });
  sheet.columns = [
    { header: "انبار", width: 26 }, { header: "کد کالا", width: 14 }, { header: "نام کالا", width: 36 },
    { header: "گروه کالا", width: 16 }, { header: "موجودی", width: 12 }, { header: "بهای واحد", width: 14 },
    { header: "ارزش موجودی", width: 16 }, { header: "مرکز فروش", width: 22 },
  ];
  sheet.getRow(1).font = { bold: true };
  const guide = workbook.addWorksheet("راهنما", { views: [{ rightToLeft: true }] });
  [
    "ستون‌های الزامی: انبار، کد کالا، موجودی. بقیه اختیاری‌اند.",
    "موجودی باید با همان واحدِ ستون «مقدار» در گزارش فروش یکپارچه باشد.",
    "کد کالا باید همان «کد محصول» گزارش فروش باشد تا سرعت فروش محاسبه شود.",
    "مرکز فروش: نام دقیق مرکز در گزارش فروش (مثلاً «فروشگاه آرمیتاژ»)؛ برای انبار مرکزی خالی بگذارید.",
    "ارزش موجودی یا بهای واحد فقط برای مالک نمایش داده می‌شود؛ بقیه ارزش را به میانگین قیمت فروش می‌بینند.",
    "هر انبار × کالا یک ردیف. نام ستون‌ها می‌تواند نام رایج راهکاران هم باشد (مثل «نام انبار»، «کد محصول»، «مانده»).",
  ].forEach((line) => guide.addRow([line]));
  guide.getColumn(1).width = 110;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
