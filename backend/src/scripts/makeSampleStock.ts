/**
 * فایل موجودی «نمونه» برای دیدن صفحه موجودی قبل از وصل شدن خروجی واقعی راهکاران.
 * کالاها و مراکز از management.db فعلی خوانده می‌شوند، ولی مقدار موجودی ساختگی است
 * و صفحه با برچسب «داده نمونه» نمایش داده می‌شود. هرگز برای تصمیم واقعی استفاده نشود.
 *
 * اجرا: npm run stock:sample -- [مسیر خروجی]
 * پیش‌فرض: STORAGE_ROOT/sources/موجودی انبار.xlsx
 */
import path from "node:path";
import fs from "node:fs";
import ExcelJS from "exceljs";
import { loadSalesContext, stockFilePath } from "../stock/stockSource";

function seeded(seed: number) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
}

async function main() {
  const output = process.argv[2] ? path.resolve(process.argv[2]) : stockFilePath();
  const sales = loadSalesContext();
  if (!sales.products.length) throw new Error("management.db فروش ندارد؛ اول داده فروش را بسازید.");
  const random = seeded(1405);
  const stores = sales.centers.filter((c) => c.startsWith("فروشگاه"));
  const warehouses = [{ name: "انبار مرکزی", center: "" }, { name: "انبار کالای ساخته‌شده", center: "" }, ...stores.map((c) => ({ name: `انبار ${c}`, center: c }))];
  const storeQty = new Map(sales.centerSales.map((r) => [`${r.center}|${r.productCode}`, r.qty]));
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("موجودی انبار", { views: [{ rightToLeft: true }] });
  sheet.addRow(["انبار", "کد کالا", "نام کالا", "گروه کالا", "موجودی", "بهای واحد", "مرکز فروش"]);
  for (const product of sales.products) {
    const daily = Math.max(0, product.qty) / 90;
    const price = product.qty > 0 && product.amount > 0 ? product.amount / product.qty : product.lifetimePrice ?? 0;
    const unitCost = Math.round(price * (0.55 + random() * 0.15));
    for (const w of warehouses) {
      const local = w.center ? (storeQty.get(`${w.center}|${product.productCode}`) ?? 0) / 90 : daily;
      let qty: number;
      if (w.center) {
        if (local <= 0) { if (random() > 0.93) qty = Math.ceil(random() * 12); else continue; }
        else { const r = random(); qty = Math.round(local * (r < 0.15 ? random() * 4 : r < 0.85 ? 8 + random() * 40 : 70 + random() * 120)); }
      } else {
        if (daily <= 0 && random() > 0.35) continue;
        qty = Math.round(daily > 0 ? daily * (random() < 0.2 ? 150 + random() * 200 : 10 + random() * 50) : 5 + random() * 80);
      }
      if (qty <= 0 && random() > 0.3) continue;
      sheet.addRow([w.name, product.productCode, product.productName, product.productGroup, qty, unitCost || null, w.center || null]);
    }
  }
  const note = workbook.addWorksheet("نمونه");
  note.addRow(["این فایل نمونه و ساختگی است؛ مقدار موجودی واقعی نیست."]);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await workbook.xlsx.writeFile(output);
  console.log(`فایل موجودی نمونه ساخته شد: ${output} (${sheet.rowCount - 1} ردیف)`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
