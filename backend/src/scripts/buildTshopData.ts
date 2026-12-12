import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import ExcelJS from "exceljs";
import { stableWorkbookReader } from "../services/stableWorkbookReader";
import { readCompatibleWorkbook } from "../services/workbookCompatibility";
import { reconcilePnlDetail } from "../analytics/pnlReconciliation";
import { classifySalesPerson, displayPersonName, normalizeSalesCenter } from "../analytics/tshopManagement";
import { parsePnlSummaryWorkbook } from "./pnlSummaryParser";
import { applyVisibilityRules, type VisibilityRule } from "../governance/dataGovernance";
import { applyOverride, type DataOverridePlan } from "../governance/dataOverrides";
import { withWorkbookReadLock } from "../services/workbookReadLock";
import { provenanceRecorder } from "../analytics/recordProvenance";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export const TSHOP_SOURCE_FILES = {
  sales: "گزارش کل فروش یکپارچه.xlsx",
  pnlDetail: "سود و زیان به تفکیک بازاریاب و کالا.xlsx",
  receivables: "مانده مطالبات مهرثمین.xlsx",
  pnlSummary: "دیتای سود و زیان نسبی و تخمینی.xlsx",
  club: "گزارش باشگاه مشتریان.xlsx",
} as const;

export type TshopSourceKey = keyof typeof TSHOP_SOURCE_FILES;

export interface TshopBuildResult {
  outputPath: string;
  backupPath: string | null;
  builtAt: string;
  counts: Record<string, number>;
}

function argument(name: string, fallback: string, positionalIndex: number): string {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return path.resolve(process.argv[index + 1]);
  const positional = process.argv.slice(2).filter((value) => !value.startsWith("--"));
  return positional[positionalIndex] ? path.resolve(positional[positionalIndex]) : path.resolve(fallback);
}

function scalar(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ("result" in value) return value.result ?? null;
  if ("text" in value) return value.text;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  return String(value);
}

function text(row: ExcelJS.Row, column: number): string {
  const value = scalar(row.getCell(column).value);
  return value === null ? "" : String(value).replaceAll("ي", "ی").replaceAll("ك", "ک").replace(/\s+/g, " ").trim();
}

function number(row: ExcelJS.Row, column: number): number {
  const value = scalar(row.getCell(column).value);
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value ?? "").replaceAll(",", ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function period(value: string): { date: string; year: number; month: number } {
  const normalized = value.replaceAll("-", "/");
  const [year, month] = normalized.split("/").map(Number);
  if (!year || !month || month < 1 || month > 12) throw new Error(`تاریخ شمسی نامعتبر: ${value}`);
  return { date: normalized, year, month };
}

function monthNumber(value: string): number {
  const index = MONTHS.indexOf(value.trim());
  if (index < 0) throw new Error(`نام ماه ناشناخته: ${value}`);
  return index + 1;
}

function invoiceKey(parts: (string | number)[]): string {
  return parts.map((part) => String(part).trim()).join("|");
}

async function workbook(filePath: string): Promise<ExcelJS.Workbook> {
  if (!fs.existsSync(filePath)) throw new Error(`فایل داده پیدا نشد: ${filePath}`);
  return withWorkbookReadLock(async () => {
    return readCompatibleWorkbook(filePath);
  });
}

function normalizedHeader(value: string): string {
  return value
    .replaceAll("ي", "ی")
    .replaceAll("ك", "ک")
    .replace(/[\u200c\u200f\u202a-\u202e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function requiredHeaderColumns(row: ExcelJS.Row, sheetName: string, required: readonly string[], optional: readonly string[] = []): Record<string, number> {
  const columns = new Map<string, number>();
  for (let column = 1; column <= row.cellCount; column += 1) {
    const header = normalizedHeader(text(row, column));
    if (header && !columns.has(header)) columns.set(header, column);
  }
  const missing = required.filter((header) => !columns.has(normalizedHeader(header)));
  if (missing.length) throw new Error(`ستون‌های الزامی شیت «${sheetName}» پیدا نشد: ${missing.join("، ")}`);
  return Object.fromEntries([...required, ...optional].filter(header => columns.has(normalizedHeader(header))).map(header => [header, columns.get(normalizedHeader(header))!]));
}

type RowHandler = (row: ExcelJS.Row, rowNumber: number) => void;

async function streamSelectedWorksheets(filePath: string, handlers: Record<string, RowHandler>): Promise<Set<string>> {
  if (!fs.existsSync(filePath)) throw new Error(`فایل داده پیدا نشد: ${filePath}`);
  return withWorkbookReadLock(async () => {
    const found = new Set<string>();
    const reader = await stableWorkbookReader(filePath);
    for await (const worksheet of reader) {
      const worksheetName = (worksheet as unknown as { name: string }).name;
      const handler = handlers[worksheetName];
      if (!handler) {
        for await (const _row of worksheet) { /* drain */ }
        continue;
      }
      found.add(worksheetName);
      for await (const row of worksheet) handler(row as ExcelJS.Row, row.number);
    }
    return found;
  });
}

export function createTshopSchema(db: Database.Database) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE sales_lines (
      invoice_type TEXT, center TEXT, employee TEXT, customer_code TEXT, customer_name TEXT,
      invoice_no TEXT, invoice_key TEXT, invoice_date_jalali TEXT, year_jalali INTEGER, month_num INTEGER,
      product_code TEXT, product_name TEXT, product_group TEXT, qty REAL, net_amount REAL
    );
    CREATE TABLE club_invoices (
      customer_code TEXT, customer_name TEXT, invoice_key TEXT, invoice_date_jalali TEXT,
      year_jalali INTEGER, month_num INTEGER
    );
    CREATE TABLE club_lines (
      center TEXT, cashier TEXT, customer_code TEXT, customer_name TEXT, birth_date_jalali TEXT, mobile TEXT,
      invoice_key TEXT, invoice_date_jalali TEXT, year_jalali INTEGER, month_num INTEGER,
      product_code TEXT, product_name TEXT, qty REAL, net_sales REAL,
      credit_earned REAL, credit_used REAL, points_earned REAL, points_used REAL,
      recency_days REAL, frequency REAL, monetary_value REAL, relationship_length_days REAL
    );
    CREATE TABLE receivables (
      customer_code TEXT, customer_name TEXT, customer_group TEXT, invoice_no TEXT, invoice_date_jalali TEXT,
      year_jalali INTEGER, month_num INTEGER, invoice_net_amount REAL, amount_paid REAL, amount_unpaid REAL,
      debt_age_days REAL, collection_delay_days REAL, visitor TEXT, settlement_method TEXT, invoice_kind TEXT
    );
    CREATE TABLE pnl_summary (
      item TEXT, item_key TEXT, category TEXT, amount_rial REAL, period_date TEXT,
      year_jalali INTEGER, month_num INTEGER, month_seq INTEGER
    );
    CREATE TABLE pnl_detail (
      center TEXT, person TEXT, person_role TEXT, customer_code TEXT, customer_name TEXT, invoice_no TEXT,
      invoice_date_jalali TEXT, year_jalali INTEGER, month_num INTEGER, product_code TEXT, product_name TEXT,
      qty REAL, net_sales REAL, gross_profit REAL, net_profit REAL
    );
    CREATE TABLE targets (
      target_type TEXT, entity TEXT, product_group TEXT, year_jalali INTEGER, month_num INTEGER,
      target_qty REAL, over_target_qty REAL
    );
    CREATE INDEX idx_sales_period ON sales_lines(year_jalali, month_num);
    CREATE INDEX idx_sales_center_period ON sales_lines(center, year_jalali, month_num);
    CREATE INDEX idx_sales_employee_period ON sales_lines(employee, year_jalali, month_num);
    CREATE INDEX idx_club_period ON club_invoices(year_jalali, month_num);
    CREATE INDEX idx_club_lines_period ON club_lines(year_jalali, month_num);
    CREATE INDEX idx_club_lines_customer ON club_lines(customer_code, invoice_date_jalali);
    CREATE INDEX idx_receivables_period ON receivables(year_jalali, month_num);
    CREATE INDEX idx_pnl_summary_period ON pnl_summary(year_jalali, month_num);
    CREATE INDEX idx_pnl_detail_period ON pnl_detail(year_jalali, month_num);
    CREATE INDEX idx_targets_period ON targets(target_type, year_jalali, month_num);
  `);
}

function sourceDetailsWriter(db: Database.Database, table: string, fields: string) {
  const name = table + "_source_details";
  db.exec("CREATE TABLE IF NOT EXISTS " + name + " (source_rowid INTEGER PRIMARY KEY," + fields + ")");
  db.exec("DELETE FROM " + name);
  const argCount = fields.split(",").length + 1;
  return db.prepare("INSERT INTO " + name + " VALUES (" + Array(argCount).fill("?").join(",") + ")");
}

async function importSales(db: Database.Database, dataDir: string) {
  const provenance = provenanceRecorder(db);
  const filePath = path.join(dataDir, TSHOP_SOURCE_FILES.sales);
  const insert = db.prepare(`INSERT INTO sales_lines VALUES (
    @invoiceType,@center,@employee,@customerCode,@customerName,@invoiceNo,@invoiceKey,@date,@year,@month,
    @productCode,@productName,@productGroup,@qty,@netAmount)`);
  db.exec("CREATE TABLE IF NOT EXISTS sales_source_quantities (sale_rowid INTEGER PRIMARY KEY, source_qty REAL NOT NULL, normalized_qty REAL NOT NULL)");
  const insertSourceQty = db.prepare("INSERT INTO sales_source_quantities VALUES (?,?,?)");
  const extra = sourceDetailsWriter(db, "sales_lines", "primary_qty REAL,quantity_unit TEXT,gross_amount REAL,deductions REAL,additions REAL");
  let salesColumns: Record<string, number> | null = null;
  const salesHandler: RowHandler = (row, rowNumber) => {
      if (rowNumber === 1) {
        salesColumns = requiredHeaderColumns(row, "گزارش فروش", [
          "نوع فاکتور", "مرکز فروش", "کارمند فروش", "نام مشتري", "کد مشتری", "شماره فاکتور",
          "تاریخ", "کد محصول", "نام محصول", "گروه کالا", "مقدار", "خالص فروش",
        ], [
          "مقدار به واحد اصلی", "واحد سنجش", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش",
        ]);
        return;
      }
      if (!salesColumns) throw new Error("هدر شیت «گزارش فروش» خوانده نشده است.");
      const rawDate = text(row, salesColumns["تاریخ"]);
      if (!rawDate) return;
      const dateInfo = period(rawDate);
      const invoiceType = text(row, salesColumns["نوع فاکتور"]);
      const center = normalizeSalesCenter(text(row, salesColumns["مرکز فروش"]));
      const employee = displayPersonName(text(row, salesColumns["کارمند فروش"]));
      const rawInvoice = text(row, salesColumns["شماره فاکتور"]);
      const customerCode = text(row, salesColumns["کد مشتری"]);
      const returning = invoiceType.includes("برگشت");
      // فروش تعدادی فقط از ستون رسمی «مقدار» خوانده می‌شود؛ «مقدار به واحد اصلی»
      // واحد دیگری دارد و استفاده از آن جمع فروش تعدادی را تغییر می‌دهد.
      const rawQty = number(row, salesColumns["مقدار"]);
      const qty = returning ? -Math.abs(rawQty) : Math.abs(rawQty);
      const inserted = insert.run({
        invoiceType, center, employee, customerCode, customerName: text(row, salesColumns["نام مشتري"]), invoiceNo: rawInvoice,
        invoiceKey: invoiceKey([dateInfo.date, center, employee, rawInvoice || `customer:${customerCode || rowNumber}`]),
        date: dateInfo.date, year: dateInfo.year, month: dateInfo.month, productCode: text(row, salesColumns["کد محصول"]),
        productName: text(row, salesColumns["نام محصول"]), productGroup: text(row, salesColumns["گروه کالا"]),
        qty, netAmount: number(row, salesColumns["خالص فروش"]),
      });
      provenance("sales_lines", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.sales, "گزارش فروش", rowNumber);
      if (rawQty !== qty) insertSourceQty.run(inserted.lastInsertRowid, rawQty, qty);
      const unitColumn = salesColumns["واحد سنجش"];
      const optionalNumber = (field: string) => salesColumns?.[field] ? number(row, salesColumns[field]) : null;
      extra.run(inserted.lastInsertRowid, optionalNumber("مقدار به واحد اصلی"), unitColumn ? text(row, unitColumn) : null,
        optionalNumber("مبلغ ناخالص فروش"), optionalNumber("کسورات فروش"), optionalNumber("اضافات فروش"));
  };

  const targetSheets: { name: string; type: string }[] = [
    { name: "تارگت ایکامرس", type: "ecommerce" },
    { name: "تارگت ویزیتور", type: "visitor" },
    { name: "تارگت فروشگاه", type: "branch" },
    { name: "تارگت صندوق دار", type: "cashier" },
  ];
  const insertTarget = db.prepare("INSERT INTO targets VALUES (@type,@entity,@group,@year,@month,@target,@overTarget)");
  db.exec("CREATE TABLE IF NOT EXISTS cashier_target_branches (target_rowid INTEGER PRIMARY KEY, center TEXT NOT NULL)");
  const insertTargetBranch = db.prepare("INSERT INTO cashier_target_branches VALUES (?,?)");
  const handlers: Record<string, RowHandler> = { "گزارش فروش": salesHandler };
  for (const source of targetSheets) {
    handlers[source.name] = (row, rowNumber) => {
        if (rowNumber === 1) return;
        const monthName = text(row, 3);
        if (!monthName) return;
        const inserted = insertTarget.run({
          type: source.type, entity: source.type === "branch" ? normalizeSalesCenter(text(row, 1)) : displayPersonName(text(row, 1)),
          group: text(row, 2), month: monthNumber(monthName), target: number(row, 4),
          overTarget: number(row, 5), year: number(row, 6),
        });
        provenance("targets", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.sales, source.name, rowNumber);
        const branch = source.type === "cashier" ? normalizeSalesCenter(text(row, 7)) : "";
        if (branch) insertTargetBranch.run(inserted.lastInsertRowid, branch);
    };
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec("DELETE FROM cashier_target_branches; DELETE FROM sales_source_quantities; DELETE FROM sales_lines_source_details");
      const found = await streamSelectedWorksheets(filePath, handlers);
      if (!found.has("گزارش فروش")) throw new Error("شیت «گزارش فروش» پیدا نشد.");
      db.exec("COMMIT");
      return;
    } catch (error) {
      db.exec("ROLLBACK");
      lastError = error;
      // WorkbookReader در فشار CPU/IO گاهی metadata شیت را در اولین تلاش کامل
      // نمی‌خواند. تراکنش کاملاً rollback شده، پس یک retry تمیز و بدون ردیف تکراری امن است.
      if (attempt === 2) throw error;
    }
  }
  throw lastError;
}

async function importClub(db: Database.Database, dataDir: string) {
  const provenance = provenanceRecorder(db);
  const filePath = path.join(dataDir, TSHOP_SOURCE_FILES.club);
  const insertInvoice = db.prepare("INSERT INTO club_invoices VALUES (@customerCode,@customerName,@invoiceKey,@date,@year,@month)");
  const insertLine = db.prepare(`INSERT INTO club_lines VALUES (
    @center,@cashier,@customerCode,@customerName,@birthDate,@mobile,@invoiceKey,@date,@year,@month,
    @productCode,@productName,@qty,@netSales,@creditEarned,@creditUsed,@pointsEarned,@pointsUsed,
    @recencyDays,@frequency,@monetaryValue,@relationshipLength)`);
  const extra = sourceDetailsWriter(db, "club_lines", "document_type TEXT,primary_qty REAL,quantity_unit TEXT,gross_amount REAL,deductions REAL,additions REAL,payable_amount REAL");
  const seen = new Set<string>();
  // Do not materialize the entire 27-column workbook in the web process.
  // The transaction belongs to the unpublished temporary DB, so a late read
  // failure rolls back and cannot expose a partially imported club report.
  await withWorkbookReadLock(async () => {
    const reader = await stableWorkbookReader(filePath);
    let sheetIndex = 0;
    db.exec("BEGIN IMMEDIATE");
    try {
      for await (const sheet of reader) {
        const sheetName = (sheet as unknown as { name: string }).name;
        const firstSheet = sheetIndex++ === 0;
        for await (const raw of sheet) {
          const row = raw as ExcelJS.Row;
          const rowNumber = row.number;
          if (!firstSheet || rowNumber === 1 || !row.hasValues) continue;
          const dateInfo = period(text(row, 9));
          const customerCode = text(row, 5);
          const key = invoiceKey([dateInfo.date, normalizeSalesCenter(text(row, 2)), text(row, 8), customerCode]);
          const inserted = insertLine.run({
            center: normalizeSalesCenter(text(row, 2)), cashier: displayPersonName(text(row, 3)), customerCode,
            customerName: text(row, 4), birthDate: text(row, 6), mobile: text(row, 7), invoiceKey: key,
            date: dateInfo.date, year: dateInfo.year, month: dateInfo.month, productCode: text(row, 10),
            productName: text(row, 11), qty: number(row, 14), netSales: number(row, 19), creditEarned: number(row, 20),
            creditUsed: number(row, 21), pointsEarned: number(row, 22), pointsUsed: number(row, 23),
            recencyDays: number(row, 24), frequency: number(row, 25), monetaryValue: number(row, 26),
            relationshipLength: number(row, 27),
          });
          extra.run(inserted.lastInsertRowid, text(row, 1), number(row, 12), text(row, 13), number(row, 15), number(row, 16), number(row, 17), number(row, 18));
          provenance("club_lines", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.club, sheetName, rowNumber);
          if (!seen.has(key)) {
            seen.add(key);
            const invoice = insertInvoice.run({ customerCode, customerName: text(row, 4), invoiceKey: key, date: dateInfo.date, year: dateInfo.year, month: dateInfo.month });
            provenance("club_invoices", invoice.lastInsertRowid, TSHOP_SOURCE_FILES.club, sheetName, rowNumber);
          }
          // Keep health/status requests responsive during the import.
          if (rowNumber % 256 === 0) await new Promise<void>(resolve => setImmediate(resolve));
        }
      }
      if (!sheetIndex) throw new Error("فایل باشگاه مشتریان هیچ شیتی ندارد.");
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });
}

async function importReceivables(db: Database.Database, dataDir: string) {
  const provenance = provenanceRecorder(db);
  const book = await workbook(path.join(dataDir, TSHOP_SOURCE_FILES.receivables));
  const sheet = book.worksheets[0];
  const extra = sourceDetailsWriter(db, "receivables", "account_label TEXT,customer_debt_snapshot REAL");
  const insert = db.prepare(`INSERT INTO receivables VALUES (
    @customerCode,@customerName,@customerGroup,@invoiceNo,@date,@year,@month,@invoiceNet,@paid,@unpaid,@age,@delay,@visitor,@settlement,@kind)`);
  const run = db.transaction(() => {
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const dateInfo = period(text(row, 9));
      const inserted = insert.run({
        customerCode: text(row, 2), customerName: text(row, 3), customerGroup: text(row, 4), invoiceNo: text(row, 6),
        date: dateInfo.date, year: dateInfo.year, month: dateInfo.month, invoiceNet: number(row, 10), paid: number(row, 11),
        unpaid: number(row, 12), age: number(row, 13), delay: number(row, 14), visitor: displayPersonName(text(row, 15)),
        settlement: text(row, 7), kind: text(row, 8),
      });
      extra.run(inserted.lastInsertRowid, text(row, 1), number(row, 5));
      provenance("receivables", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.receivables, sheet.name, rowNumber);
    });
  });
  run();
}

async function importPnlSummary(db: Database.Database, dataDir: string) {
  const provenance = provenanceRecorder(db);
  const summaryBook = await workbook(path.join(dataDir, TSHOP_SOURCE_FILES.pnlSummary));
  const fallbackYear = (db.prepare("SELECT MAX(year_jalali) AS year FROM sales_lines").get() as { year: number | null }).year ?? 0;
  const summaryRows = parsePnlSummaryWorkbook(summaryBook, fallbackYear);
  const insertSummary = db.prepare("INSERT INTO pnl_summary VALUES (@item,@key,@category,@amount,@date,@year,@month,@seq)");
  const runSummary = db.transaction(() => {
    for (const row of summaryRows) {
      const inserted = insertSummary.run({ item: row.item, key: row.itemKey, category: row.category, amount: row.amountRial,
        date: row.periodDate, year: row.yearJalali, month: row.monthNum, seq: row.monthSeq });
      provenance("pnl_summary", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.pnlSummary, row.sourceSheet ?? "", row.sourceRow ?? null);
    }
  });
  runSummary();

}

async function importPnlDetail(db: Database.Database, dataDir: string) {
  const provenance = provenanceRecorder(db);
  const detailBook = await workbook(path.join(dataDir, TSHOP_SOURCE_FILES.pnlDetail));
  const detailSheet = detailBook.worksheets[0];
  const detailColumns = requiredHeaderColumns(detailSheet.getRow(1), detailSheet.name, [
    "فروشگاه", "صندوقدار", "نام مشتري", "کد مشتری", "شماره فاکتور", "تاریخ",
    "کد محصول", "نام محصول", "مقدار", "فروش خالص", "سود ناویژه", "سود ویژه", "ب.ت.ک.ف", "سهم از هزینه های ثابت",
  ], [
    "نوع سند", "واحد سنجش", "مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "مبلغ قابل پرداخت", "ب.ت.ک",
  ]);
  const extra = sourceDetailsWriter(db, "pnl_detail", "document_type TEXT,quantity_unit TEXT,gross_amount REAL,deductions REAL,additions REAL,payable_amount REAL,unit_cost REAL,cost_of_goods REAL,allocated_fixed_cost REAL,expense_share_source REAL");
  const expenseShareColumn = detailSheet.getRow(1).values;
  const expenseShareIndex = Array.isArray(expenseShareColumn) ? expenseShareColumn.findIndex(value => String(value ?? "").trim() === "درصد سهم از هزینه ها") : -1;
  const reconciliationRows: Parameters<typeof reconcilePnlDetail>[0][number][] = [];
  const insertDetail = db.prepare(`INSERT INTO pnl_detail VALUES (
    @center,@person,@role,@customerCode,@customerName,@invoiceNo,@date,@year,@month,@productCode,@productName,
    @qty,@netSales,@grossProfit,@netProfit)`);
  const runDetail = db.transaction(() => {
    detailSheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const dateInfo = period(text(row, detailColumns["تاریخ"]));
      const rawPerson = text(row, detailColumns["صندوقدار"]);
      reconciliationRows.push({period:dateInfo.date.slice(0,7),netSales:number(row,detailColumns["فروش خالص"]),cogs:number(row,detailColumns["ب.ت.ک.ف"]),grossProfit:number(row,detailColumns["سود ناویژه"]),allocatedCosts:number(row,detailColumns["سهم از هزینه های ثابت"]),netProfit:number(row,detailColumns["سود ویژه"])});
      const inserted = insertDetail.run({
        center: normalizeSalesCenter(text(row, detailColumns["فروشگاه"])), person: displayPersonName(rawPerson), role: classifySalesPerson(rawPerson),
        customerCode: text(row, detailColumns["کد مشتری"]), customerName: text(row, detailColumns["نام مشتري"]),
        invoiceNo: text(row, detailColumns["شماره فاکتور"]), date: dateInfo.date,
        year: dateInfo.year, month: dateInfo.month, productCode: text(row, detailColumns["کد محصول"]),
        productName: text(row, detailColumns["نام محصول"]), qty: number(row, detailColumns["مقدار"]),
        netSales: number(row, detailColumns["فروش خالص"]), grossProfit: number(row, detailColumns["سود ناویژه"]),
        // مبنای سود خالص، حاشیه سود، رتبه‌بندی و تمام تحلیل‌های تفصیلی دقیقاً ستون «سود ویژه» است.
        netProfit: number(row, detailColumns["سود ویژه"]),
      });
      const optionalText = (field: string) => detailColumns[field] ? text(row, detailColumns[field]) : null;
      extra.run(inserted.lastInsertRowid, optionalText("نوع سند"), optionalText("واحد سنجش"),
        ...["مبلغ ناخالص فروش", "کسورات فروش", "اضافات فروش", "مبلغ قابل پرداخت", "ب.ت.ک", "ب.ت.ک.ف", "سهم از هزینه های ثابت"].map(field => detailColumns[field] ? number(row, detailColumns[field]) : null),
        expenseShareIndex > 0 ? number(row, expenseShareIndex) : null);
      provenance("pnl_detail", inserted.lastInsertRowid, TSHOP_SOURCE_FILES.pnlDetail, detailSheet.name, rowNumber);
    });
  });
  runDetail();
  upsertMeta(db,"pnl_detail_reconciliation",JSON.stringify(reconcilePnlDetail(reconciliationRows)));
}

export async function buildTshopData(
  dataDir: string,
  outputDir: string,
  beforeReplace?: () => void | Promise<void>,
  visibilityRules: readonly VisibilityRule[] = [],
  overridePlans: readonly DataOverridePlan[] = [],
  scheduledSource?: { generation: string; fingerprint: string; slot: string },
): Promise<TshopBuildResult> {
  fs.mkdirSync(outputDir, { recursive: true });
  const output = path.join(outputDir, "management.db");
  const temporary = `${output}.tmp`;
  const backup = path.join(outputDir, "management.previous.db");
  if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  const db = new Database(temporary);
  const counts: Record<string, number> = {};
  let builtAt = "";
  try {
    createTshopSchema(db);
    await importSales(db, dataDir);
    await importClub(db, dataDir);
    await importReceivables(db, dataDir);
    await importPnlSummary(db, dataDir);
    await importPnlDetail(db, dataDir);
    const visibilityResult = applyVisibilityRules(db, visibilityRules);
    for (const plan of overridePlans) applyOverride(db, plan);
    builtAt = new Date().toISOString();
    db.prepare("INSERT INTO meta VALUES ('built_at_iso', ?)").run(builtAt);
    db.prepare("INSERT INTO meta VALUES ('source_dir', ?)").run(dataDir);
    if (scheduledSource) {
      upsertMeta(db, "scheduled_generation", scheduledSource.generation);
      upsertMeta(db, "scheduled_fingerprint", scheduledSource.fingerprint);
      upsertMeta(db, "scheduled_slot", scheduledSource.slot);
    }
    db.prepare("INSERT INTO meta VALUES ('governance_rules_applied', ?)").run(String(visibilityRules.filter((rule) => rule.active).length));
    db.prepare("INSERT INTO meta VALUES ('governance_rows_hidden', ?)").run(JSON.stringify(visibilityResult.removed));
    db.prepare("INSERT INTO meta VALUES ('sales_quantity_source', 'گزارش فروش / مقدار')").run();
    db.prepare("INSERT INTO meta VALUES ('sales_rial_source', 'گزارش فروش / خالص فروش')").run();
    db.prepare("INSERT INTO meta VALUES ('pnl_detail_profit_source', 'سود و زیان تفصیلی / سود ویژه')").run();
    db.prepare("INSERT INTO meta VALUES ('loyalty_tier_rule', 'Bronze<=499; Silver=500..1999; Golden>=2000')").run();
    for (const table of ["sales_lines", "club_invoices", "club_lines", "receivables", "pnl_summary", "pnl_detail", "targets"]) {
      const count = (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
      counts[table] = count;
      db.prepare("INSERT INTO meta VALUES (?, ?)").run(`rows_${table}`, String(count));
    }
    const quickCheck = db.pragma("quick_check", { simple: true });
    if (quickCheck !== "ok") throw new Error(`اعتبارسنجی دیتابیس ناموفق بود: ${String(quickCheck)}`);
    db.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  let backupPath: string | null = null;
  await beforeReplace?.();
  if (fs.existsSync(output)) {
    fs.copyFileSync(output, backup);
    backupPath = backup;
  }
  // rename روی همان volume، فایل مقصد را اتمیک جایگزین می‌کند. بنابراین حتی اگر
  // پردازش درست در لحظه انتشار متوقف شود، یا نسخه قبلی یا نسخه جدید کامل باقی می‌ماند.
  fs.renameSync(temporary, output);
  return { outputPath: output, backupPath, builtAt, counts };
}

const TSHOP_TABLES = ["sales_lines", "club_invoices", "club_lines", "receivables", "pnl_summary", "pnl_detail", "targets"] as const;

export const TSHOP_SOURCE_TABLES: Record<TshopSourceKey, readonly string[]> = {
  sales: ["sales_lines", "targets"],
  club: ["club_invoices", "club_lines"],
  receivables: ["receivables"],
  pnlSummary: ["pnl_summary"],
  pnlDetail: ["pnl_detail"],
};

async function importTshopSource(db: Database.Database, dataDir: string, sourceKey: TshopSourceKey): Promise<void> {
  switch (sourceKey) {
    case "sales":
      await importSales(db, dataDir);
      return;
    case "club":
      await importClub(db, dataDir);
      return;
    case "receivables":
      await importReceivables(db, dataDir);
      return;
    case "pnlSummary":
      await importPnlSummary(db, dataDir);
      return;
    case "pnlDetail":
      await importPnlDetail(db, dataDir);
      return;
  }
}

function upsertMeta(db: Database.Database, key: string, value: string): void {
  db.prepare(`INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, value);
}

export async function refreshTshopSourceData(
  dataDir: string,
  outputDir: string,
  sourceKey: TshopSourceKey,
  beforeReplace?: () => void | Promise<void>,
  visibilityRules: readonly VisibilityRule[] = [],
  overridePlans: readonly DataOverridePlan[] = [],
  publishedSources?: { generation: string; fingerprint: string; slot: string },
): Promise<TshopBuildResult> {
  fs.mkdirSync(outputDir, { recursive: true });
  const output = path.join(outputDir, "management.db");
  if (!fs.existsSync(output)) throw new Error("دیتابیس فعلی برای بروزرسانی جزئی موجود نیست.");

  const temporary = `${output}.${sourceKey}.tmp`;
  const backup = path.join(outputDir, "management.previous.db");
  if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  fs.copyFileSync(output, temporary);

  const db = new Database(temporary);
  const counts: Record<string, number> = {};
  const builtAt = new Date().toISOString();
  try {
    provenanceRecorder(db);
    for (const table of TSHOP_SOURCE_TABLES[sourceKey]) {
      db.exec(`DELETE FROM ${table}`);
      db.prepare("DELETE FROM record_provenance WHERE table_name=?").run(table);
    }
    await importTshopSource(db, dataDir, sourceKey);
    const visibilityResult = applyVisibilityRules(db, visibilityRules);
    for (const plan of overridePlans) applyOverride(db, plan);
    upsertMeta(db, "built_at_iso", builtAt);
    upsertMeta(db, "source_dir", dataDir);
    upsertMeta(db, "last_refresh_source", sourceKey);
    if (publishedSources) {
      upsertMeta(db, "scheduled_generation", publishedSources.generation);
      upsertMeta(db, "scheduled_fingerprint", publishedSources.fingerprint);
      upsertMeta(db, "scheduled_slot", publishedSources.slot);
    }
    upsertMeta(db, `source_${sourceKey}_refreshed_at`, builtAt);
    upsertMeta(db, "governance_rules_applied", String(visibilityRules.filter((rule) => rule.active).length));
    upsertMeta(db, "governance_rows_hidden", JSON.stringify(visibilityResult.removed));
    upsertMeta(db, "sales_quantity_source", "گزارش فروش / مقدار");
    upsertMeta(db, "sales_rial_source", "گزارش فروش / خالص فروش");
    upsertMeta(db, "pnl_detail_profit_source", "سود و زیان تفصیلی / سود ویژه");
    upsertMeta(db, "loyalty_tier_rule", "Bronze<=499; Silver=500..1999; Golden>=2000");
    for (const table of TSHOP_TABLES) {
      const count = (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
      counts[table] = count;
      upsertMeta(db, `rows_${table}`, String(count));
    }
    const quickCheck = db.pragma("quick_check", { simple: true });
    if (quickCheck !== "ok") throw new Error(`اعتبارسنجی دیتابیس ناموفق بود: ${String(quickCheck)}`);
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch (error) {
    db.close();
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    throw error;
  }
  db.close();

  await beforeReplace?.();
  fs.copyFileSync(output, backup);
  fs.renameSync(temporary, output);
  return { outputPath: output, backupPath: backup, builtAt, counts };
}

async function main() {
  const dataDir = argument("--data-dir", "../../data", 0);
  const outputDir = argument("--output-dir", "./tshop-data/output", 1);
  const result = await buildTshopData(dataDir, outputDir);
  console.log(`TShop management data created: ${result.outputPath}`);
  console.log(JSON.stringify({ builtAt: result.builtAt, counts: result.counts }));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
