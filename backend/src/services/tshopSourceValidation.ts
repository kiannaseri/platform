import ExcelJS from "exceljs";
import { stableWorkbookReader } from "./stableWorkbookReader";
import { readCompatibleWorkbook } from "./workbookCompatibility";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TshopSourceKey } from "../scripts/buildTshopData";
import { parsePnlSummaryWorkbook } from "../scripts/pnlSummaryParser";
import { withWorkbookReadLock } from "./workbookReadLock";
import { CASHIER_TARGETS_WITH_BRANCH, normalizeSourceHeader, PNL_MONTHS, PNL_DETAIL_ALLOCATION_CONTRACT, ROW_SOURCE_CONTRACTS, TARGET_CONTRACTS, type RowSourceContract } from "./tshopSourceContracts";

export interface SourceSchema { format: "rows" | "pnl-flat" | "pnl-monthly"; sheets: Array<{ role: string; headers: string[]; columnCount: number }> }
export interface SourceValidationResult { key: TshopSourceKey; sheetNames: string[]; detectedRows: number; schema: SourceSchema }
export class SourceValidationError extends Error {}

function scalar(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    if (value instanceof Date) return value;
    if ("result" in value) return value.result ?? null;
    if ("text" in value) return value.text;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    return null;
  }
  return value;
}
function cellText(value: ExcelJS.CellValue): string { return String(scalar(value) ?? "").trim(); }
function populatedColumns(row: ExcelJS.Row): number[] {
  const result: number[] = [];
  row.eachCell({ includeEmpty: false }, (cell, column) => {
    if (cellText(cell.value) || (cell.value && typeof cell.value === "object" && ("formula" in cell.value || "sharedFormula" in cell.value || "error" in cell.value))) result.push(column);
  });
  return result;
}
function fail(message: string): never { throw new SourceValidationError(message); }

function headerContract(key: TshopSourceKey, row: ExcelJS.Row, fallback: RowSourceContract): RowSourceContract {
  if (key === "sales" && fallback.title === CASHIER_TARGETS_WITH_BRANCH.title
    && normalizeSourceHeader(cellText(row.getCell(CASHIER_TARGETS_WITH_BRANCH.headers.length).value)) === "شعبه") {
    return CASHIER_TARGETS_WITH_BRANCH;
  }
  const approved = PNL_DETAIL_ALLOCATION_CONTRACT;
  return key === "pnlDetail" && approved.headers.every((header, index) => normalizeSourceHeader(cellText(row.getCell(index + 1).value)) === normalizeSourceHeader(header)) ? approved : fallback;
}

function validateHeader(sheet: string, row: ExcelJS.Row, contract: RowSourceContract) {
  const count = populatedColumns(row).at(-1) ?? 0;
  const actual = Array.from({ length: count }, (_, index) => normalizeSourceHeader(cellText(row.getCell(index + 1).value)));
  const expected = contract.headers.map(normalizeSourceHeader);
  const missing = expected.filter((header) => !actual.includes(header));
  const extra = actual.filter((header) => header && !expected.includes(header));
  if (count !== expected.length || missing.length || extra.length) fail(`قالب ${contract.title} در شیت «${sheet}» مطابق نیست؛ تعداد ستون مورد انتظار ${expected.length} و دریافتی ${count} است.${missing.length ? ` ستون‌های مفقود: ${missing.join("، ")}.` : ""}${extra.length ? ` ستون‌های ناشناخته: ${extra.join("، ")}.` : ""} فایل گزارش دیگری را در این بخش بارگذاری نکنید.`);
  if (actual.some((header, index) => header !== expected[index])) fail(`عنوان، ترتیب یا تکرار ستون‌ها در شیت «${sheet}» مطابق قالب ${contract.title} نیست. ستون‌ها را به قالب اصلی برگردانید.`);
}
function validateRow(sheet: string, row: ExcelJS.Row, contract: RowSourceContract): boolean {
  const used = populatedColumns(row); if (!used.length) return false;
  if (used.at(-1)! > contract.headers.length) fail(`ردیف ${row.number} شیت «${sheet}» مقدار در ستون خارج از ساختار ${contract.title} دارد.`);
  for (const column of contract.requiredValues) if (!cellText(row.getCell(column).value)) fail(`ردیف ${row.number} شیت «${sheet}»: مقدار الزامی ستون «${contract.headers[column - 1]}» خالی یا نتیجه فرمول ذخیره نشده است.`);
  for (const column of contract.numeric) {
    const cell = row.getCell(column); const raw = scalar(cell.value);
    // Optional calculated fields may be blank/#N/A in the official exports.
    // Required business measures were already checked above; text in a numeric field is never accepted.
    if (raw === null || raw === "") continue;
    const number = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replaceAll(",", "")) : NaN;
    if (!Number.isFinite(number)) fail(`ردیف ${row.number} شیت «${sheet}»: ستون «${contract.headers[column - 1]}» باید عددی باشد؛ ماهیت داده با گزارش ${contract.title} همخوان نیست.`);
  }
  if (contract.date) {
    const date = cellText(row.getCell(contract.date).value).replaceAll("-", "/");
    const match = date.match(/^(1[34]\d{2})\/(\d{1,2})\/(\d{1,2})$/);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12 || Number(match[3]) < 1 || Number(match[3]) > (Number(match[2]) <= 6 ? 31 : 30)) fail(`ردیف ${row.number} شیت «${sheet}»: تاریخ شمسی ستون «${contract.headers[contract.date - 1]}» معتبر نیست.`);
  } else if (contract.headers.includes("ماه")) {
    if (!PNL_MONTHS.includes(cellText(row.getCell(3).value)) || !Number.isInteger(Number(scalar(row.getCell(6).value))) || Number(scalar(row.getCell(6).value)) < 1300 || Number(scalar(row.getCell(6).value)) > 1499) fail(`ردیف ${row.number} شیت «${sheet}»: ماه یا سال تارگت معتبر نیست.`);
  }
  return true;
}
function contractFor(key: Exclude<TshopSourceKey, "pnlSummary">, sheet: string, index: number): RowSourceContract | null {
  if (key !== "sales") { if (index > 0) fail(`فایل ${ROW_SOURCE_CONTRACTS[key].title} باید فقط شیت داده همان گزارش را داشته باشد؛ شیت اضافه «${sheet}» مجاز نیست.`); return ROW_SOURCE_CONTRACTS[key]; }
  if (sheet === "گزارش فروش") return ROW_SOURCE_CONTRACTS.sales;
  if (sheet === "گزارش صندوق دار") return null; // Explicitly excluded from ETL and validation.
  return TARGET_CONTRACTS[sheet] ?? null;
}
function finishRows(key: Exclude<TshopSourceKey, "pnlSummary">, sheetNames: string[], detectedRows: number, inspectedSales: boolean, schema: SourceSchema): SourceValidationResult {
  if (!sheetNames.length) fail("فایل Excel هیچ شیتی ندارد.");
  if (key === "sales" && !inspectedSales) fail("شیت «گزارش فروش» پیدا نشد.");
  if (key === "sales") for (const sheet of sheetNames) if (sheet !== "گزارش فروش" && sheet !== "گزارش صندوق دار" && !TARGET_CONTRACTS[sheet]) fail(`شیت ناشناخته «${sheet}» متعلق به ساختار فروش یکپارچه نیست.`);
  if (!detectedRows) fail(`فایل ${ROW_SOURCE_CONTRACTS[key].title} فاقد ردیف داده معتبر است.`);
  return { key, sheetNames, detectedRows, schema };
}
function addSchema(schema: SourceSchema, key: string, sheet: string, contract: RowSourceContract) {
  schema.sheets.push({ role: key === "sales" ? sheet : key, headers: contract.headers.map(normalizeSourceHeader), columnCount: contract.headers.length });
}
export function compareSourceSchema(result: SourceValidationResult, expected?: SourceSchema): SourceValidationResult {
  if (!expected) return result;
  const branchHeaders = CASHIER_TARGETS_WITH_BRANCH.headers.map(normalizeSourceHeader);
  const normalized = (schema: SourceSchema) => {
    const sheets = schema.sheets.map((sheet) => {
      // Legacy target totals support both formats. The scorecard uses the
      // optional seventh field to identify the cashier's actual branch.
      if (result.key !== "sales" || schema.format !== "rows" || sheet.role !== CASHIER_TARGETS_WITH_BRANCH.title
        || sheet.columnCount !== branchHeaders.length || sheet.headers.length !== branchHeaders.length
        || !branchHeaders.every((header, index) => header === sheet.headers[index])) return sheet;
      return { ...sheet, headers: sheet.headers.slice(0, -1), columnCount: branchHeaders.length - 1 };
    });
    return JSON.stringify({ format: schema.format, sheets: sheets.sort((a, b) => a.role.localeCompare(b.role)) });
  };
  if (normalized(result.schema) !== normalized(expected)) fail("ساختار فایل با نسخه مرجع قبلی متفاوت است؛ نوع قالب، شیت‌های داده یا تعداد/عنوان ستون‌ها تغییر کرده‌اند. داده قبلی جایگزین نشد.");
  return result;
}

export async function validateTshopSourceFile(key: Exclude<TshopSourceKey, "pnlSummary">, workbookPath: string, expected?: SourceSchema): Promise<SourceValidationResult> {
  return withWorkbookReadLock(async () => {
    const reader = await stableWorkbookReader(workbookPath);
    const sheetNames: string[] = []; const schema: SourceSchema = { format: "rows", sheets: [] };
    let detectedRows = 0, inspectedSales = false; let validationError: SourceValidationError | null = null;
    try {
      for await (const worksheet of reader) {
        const sheet = (worksheet as unknown as { name: string }).name;
        let contract: RowSourceContract | null = null;
        try { contract = contractFor(key, sheet, sheetNames.length); } catch (error) { if (error instanceof SourceValidationError) validationError ??= error; else throw error; }
        sheetNames.push(sheet); if (sheet === "گزارش فروش") inspectedSales = true;
        let header = false;
        for await (const row of worksheet) {
          if (!contract || validationError) continue;
          try {
            if (!header) { if (row.number !== 1) fail(`هدر ستون‌های شیت «${sheet}» باید در ردیف اول باشد.`); contract = headerContract(key, row, contract); validateHeader(sheet, row, contract); addSchema(schema, key, sheet, contract); header = true; }
            else if (validateRow(sheet, row, contract) && (key !== "sales" || sheet === "گزارش فروش")) detectedRows++;
          } catch (error) { if (error instanceof SourceValidationError) validationError = error; else throw error; }
        }
        if (contract && !header && !validationError) validationError = new SourceValidationError(`هدر شیت «${sheet}» خالی است.`);
      }
    } catch { if (validationError) throw validationError; throw new Error("ساختار داخلی فایل XLSX معتبر نیست."); }
    if (validationError) throw validationError;
    return compareSourceSchema(finishRows(key, sheetNames, detectedRows, inspectedSales, schema), expected);
  });
}
function validateLoadedRows(key: Exclude<TshopSourceKey, "pnlSummary">, book: ExcelJS.Workbook, expected?: SourceSchema) {
  const schema: SourceSchema = { format: "rows", sheets: [] }; let detectedRows = 0;
  book.worksheets.forEach((sheet, index) => {
    const initial = contractFor(key, sheet.name, index); if (!initial) return;
    const contract = headerContract(key, sheet.getRow(1), initial);
    validateHeader(sheet.name, sheet.getRow(1), contract); addSchema(schema, key, sheet.name, contract);
    sheet.eachRow({ includeEmpty: false }, (row, n) => { if (n > 1 && validateRow(sheet.name, row, contract) && (key !== "sales" || sheet.name === "گزارش فروش")) detectedRows++; });
  });
  return compareSourceSchema(finishRows(key, book.worksheets.map((s) => s.name), detectedRows, Boolean(book.getWorksheet("گزارش فروش")), schema), expected);
}
async function loadWorkbookBuffer(buffer: Buffer): Promise<ExcelJS.Workbook> {
  return withWorkbookReadLock(async () => { try { return await readCompatibleWorkbook(buffer); } catch { throw new Error("ساختار داخلی فایل XLSX معتبر نیست."); } });
}
function validateSummary(book: ExcelJS.Workbook, expected?: SourceSchema): SourceValidationResult {
  if (!book.worksheets.length) fail("فایل Excel هیچ شیتی ندارد.");
  const monthly = book.worksheets.filter((sheet) => PNL_MONTHS.includes(sheet.name));
  let schema: SourceSchema;
  if (monthly.length) {
    schema = { format: "pnl-monthly", sheets: [{ role: "monthly", headers: ["شرح: C", "هزینه: D", "مبالغ اصلی: G"], columnCount: 23 }] };
    for (const sheet of monthly) {
      let width = 0; sheet.eachRow({ includeEmpty: false }, (row) => { width = Math.max(width, populatedColumns(row).at(-1) ?? 0); });
      if (width !== 23) fail(`ساختار صورت سود و زیان شیت «${sheet.name}» باید ۲۳ ستون داشته باشد؛ تعداد دریافتی ${width} است.`);
    }
    for (const sheet of book.worksheets.filter((sheet) => !PNL_MONTHS.includes(sheet.name))) {
      if (sheet.name !== "سه ماهه") fail(`شیت «${sheet.name}» متعلق به قالب صورت سود و زیان ماهانه نیست.`);
      validateHeader(sheet.name, sheet.getRow(1), { title: "جمع‌بندی سه ماهه", headers: ["کد", "عنوان", "واحد سنجش", "جمع مقداری", "بهای تمام شده", "بهای کل"], numeric: [], date: null, requiredValues: [] });
    }
  } else {
    if (book.worksheets.length !== 1) fail("قالب جدول سود و زیان باید فقط یک شیت داشته باشد.");
    const sheet = book.worksheets[0];
    const headers = normalizeSourceHeader(cellText(sheet.getCell("A1").value)) === "نام مرکز هزینه" ? ["نام مرکز هزینه", "مبلغ", "تاریخ"] : ["شرح", "مبلغ", "دوره"];
    const contract = { title: "جدول سود و زیان", headers, numeric: [2], date: 3, requiredValues: [1,2,3] };
    validateHeader(sheet.name, sheet.getRow(1), contract);
    sheet.eachRow({ includeEmpty: false }, (row, n) => { if (n > 1) validateRow(sheet.name, row, contract); });
    schema = { format: "pnl-flat", sheets: [{ role: "statement", headers: headers.map(normalizeSourceHeader), columnCount: 3 }] };
  }
  let rows: ReturnType<typeof parsePnlSummaryWorkbook>;
  try { rows = parsePnlSummaryWorkbook(book, 1405); } catch (error) { fail(`قالب صورت سود و زیان معتبر نیست: ${(error as Error).message}`); }
  const keys = new Set(rows.map((row) => row.itemKey));
  if (!["net_sales", "cogs", "net_profit"].every((key) => keys.has(key))) fail("قالب سود و زیان باید ردیف‌های فروش خالص، بهای تمام‌شده و سود ویژه/خالص را داشته باشد.");
  return compareSourceSchema({ key: "pnlSummary", sheetNames: book.worksheets.map((s) => s.name), detectedRows: rows.length, schema }, expected);
}
export async function validateTshopSourceBuffer(key: TshopSourceKey, buffer: Buffer, expected?: SourceSchema): Promise<SourceValidationResult> {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail("فایل XLSX معتبر نیست.");
  if (key === "pnlSummary") return validateSummary(await loadWorkbookBuffer(buffer), expected);
  if (buffer.length <= 256 * 1024) return validateLoadedRows(key, await loadWorkbookBuffer(buffer), expected);
  const workbookPath = path.join(tmpdir(), `tshop-source-validation-${randomUUID()}.xlsx`);
  await writeFile(workbookPath, buffer);
  try {
    try { return await validateTshopSourceFile(key, workbookPath, expected); }
    catch (error) { if (error instanceof SourceValidationError) throw error; return await validateTshopSourceFile(key, workbookPath, expected); }
  } finally { await unlink(workbookPath).catch(() => undefined); }
}
