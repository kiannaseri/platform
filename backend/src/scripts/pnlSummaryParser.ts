import ExcelJS from "exceljs";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const REQUIRED_KEYS = ["gross_sales", "net_sales", "cogs", "gross_profit", "net_profit"] as const;

export interface ParsedPnlSummaryRow {
  item: string;
  itemKey: string;
  category: string;
  amountRial: number;
  periodDate: string;
  yearJalali: number;
  monthNum: number;
  monthSeq: number;
  sourceSheet?: string;
  sourceRow?: number;
}

function scalar(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ("result" in value) return value.result ?? null;
  if ("text" in value) return value.text;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  return null;
}

function normalizeText(value: unknown): string {
  return String(value ?? "")
    .replaceAll("ي", "ی")
    .replaceAll("ك", "ک")
    .replace(/[\u200c\u200f\u202a-\u202e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cellText(cell: ExcelJS.Cell): string {
  return normalizeText(scalar(cell.value));
}

function cellNumber(cell: ExcelJS.Cell): number | null {
  const value = scalar(cell.value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value.replaceAll(",", "").replaceAll("٬", "").replaceAll("٫", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export function pnlItemKey(item: string): string {
  const normalized = normalizeText(item).replace(/[()\/]/g, " ").replace(/\s+/g, " ");
  if (normalized.includes("فروش خالص")) return "net_sales";
  if (normalized.includes("فروش ناخالص")) return "gross_sales";
  if (normalized.includes("بهای تمام شده")) return "cogs";
  if (/(?:سود|زیان).*قبل از مالیات/.test(normalized)) return "profit_before_tax";
  if (normalized.includes("سود ناخالص") || normalized.includes("نا ویژه") || normalized.includes("ناویژه")) return "gross_profit";
  if (normalized.includes("سود خالص") || (normalized.includes("ویژه") && !normalized.includes("نا ویژه") && !normalized.includes("ناویژه"))) return "net_profit";
  return "other";
}

export function pnlCategory(item: string, key: string): string {
  if (key === "net_sales" || key === "gross_sales") return "فروش";
  if (key === "cogs") return "بهای تمام‌شده";
  if (key === "gross_profit" || key === "net_profit" || key === "profit_before_tax") return "سود و زیان";
  if (item.includes("برگشت") || item.includes("تخفیف")) return "کسورات فروش";
  return "هزینه";
}

function normalizedAmount(amount: number, key: string, category: string): number {
  if (key === "cogs" || category === "هزینه" || category === "کسورات فروش") return Math.abs(amount);
  return amount;
}

function makeRow(item: string, amount: number, year: number, month: number): ParsedPnlSummaryRow {
  const itemKey = pnlItemKey(item);
  const category = pnlCategory(item, itemKey);
  return {
    item,
    itemKey,
    category,
    amountRial: normalizedAmount(amount, itemKey, category),
    periodDate: `${year}/${String(month).padStart(2, "0")}/01`,
    yearJalali: year,
    monthNum: month,
    monthSeq: year * 12 + month,
  };
}

function parsePeriod(value: string): { year: number; month: number } | null {
  const match = normalizeText(value).replaceAll("-", "/").match(/(13\d{2}|14\d{2})\/(\d{1,2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

function parseLegacy(book: ExcelJS.Workbook): ParsedPnlSummaryRow[] | null {
  const sheet = book.worksheets[0];
  if (!sheet) return [];
  const rows: ParsedPnlSummaryRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const period = parsePeriod(cellText(row.getCell(3)));
    const item = cellText(row.getCell(1));
    const amount = cellNumber(row.getCell(2));
    if (!period || !item || amount === null) return;
    rows.push({ ...makeRow(item, amount, period.year, period.month), sourceSheet: sheet.name, sourceRow: row.number });
  });
  return rows.length ? rows : null;
}

function sheetMonth(sheet: ExcelJS.Worksheet): number | null {
  const normalizedName = normalizeText(sheet.name);
  const direct = MONTHS.indexOf(normalizedName);
  if (direct >= 0) return direct + 1;
  const title = [sheet.getCell("C1"), sheet.getCell("C2"), sheet.getCell("A1")].map(cellText).join(" ");
  const fromTitle = MONTHS.findIndex((month) => title.includes(month));
  return fromTitle >= 0 ? fromTitle + 1 : null;
}

function sheetYear(sheet: ExcelJS.Worksheet, fallbackYear: number): number {
  for (let rowNumber = 1; rowNumber <= Math.min(sheet.rowCount, 12); rowNumber += 1) {
    for (let column = 1; column <= Math.min(sheet.columnCount, 12); column += 1) {
      const match = cellText(sheet.getCell(rowNumber, column)).match(/\b(13\d{2}|14\d{2})\b/);
      if (match) return Number(match[1]);
    }
  }
  if (fallbackYear >= 1300 && fallbackYear <= 1499) return fallbackYear;
  throw new Error(`سال شمسی در شیت «${sheet.name}» مشخص نیست و سال مرجع معتبری نیز وجود ندارد.`);
}

function parseMonthlySheet(sheet: ExcelJS.Worksheet, month: number, fallbackYear: number): ParsedPnlSummaryRow[] {
  const year = sheetYear(sheet, fallbackYear);
  const keyRows = new Map<string, number>();
  let netProfitRow = 0;

  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const key = pnlItemKey(cellText(sheet.getCell(rowNumber, 3)));
    if (key === "other") continue;
    if (!keyRows.has(key)) keyRows.set(key, rowNumber);
    if (key === "net_profit") netProfitRow = rowNumber;
  }

  for (const requiredKey of REQUIRED_KEYS) {
    if (!keyRows.has(requiredKey)) throw new Error(`ردیف الزامی «${requiredKey}» در شیت «${sheet.name}» پیدا نشد.`);
  }
  if (!netProfitRow) throw new Error(`ردیف سود خالص در شیت «${sheet.name}» پیدا نشد.`);

  const rows: ParsedPnlSummaryRow[] = [];
  for (let rowNumber = 1; rowNumber <= netProfitRow; rowNumber += 1) {
    const itemCell = sheet.getCell(rowNumber, 3);
    const item = cellText(itemCell);
    if (!item) continue;
    const key = pnlItemKey(item);
    if (key !== "other") {
      const amount = cellNumber(sheet.getCell(rowNumber, 7));
      if (amount === null) throw new Error(`مقدار محاسبه‌شده «${item}» در شیت «${sheet.name}» ذخیره نشده است؛ فایل را در Excel باز و Save کنید.`);
      rows.push({ ...makeRow(item, amount, year, month), sourceSheet: sheet.name, sourceRow: rowNumber });
      continue;
    }
    const detailAmount = cellNumber(sheet.getCell(rowNumber, 4));
    if (detailAmount !== null) rows.push({ ...makeRow(item, detailAmount, year, month), sourceSheet: sheet.name, sourceRow: rowNumber });
  }
  return rows;
}

export function parsePnlSummaryWorkbook(book: ExcelJS.Workbook, fallbackYear: number): ParsedPnlSummaryRow[] {
  const legacyRows = parseLegacy(book);
  if (legacyRows) return legacyRows;

  const rows = book.worksheets.flatMap((sheet) => {
    const month = sheetMonth(sheet);
    return month === null ? [] : parseMonthlySheet(sheet, month, fallbackYear);
  });
  if (!rows.length) throw new Error("هیچ شیت ماهانه یا جدول استاندارد سود و زیان در فایل پیدا نشد.");
  return rows;
}
