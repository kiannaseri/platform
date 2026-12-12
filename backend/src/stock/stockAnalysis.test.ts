import test from "node:test";
import assert from "node:assert/strict";
import { analyzeStock, coverageStatus, matchCenter, type StockRow } from "./stockAnalysis";

const row = (warehouse: string, productCode: string, qty: number, costValue: number | null = null, center: string | null = null): StockRow =>
  ({ warehouse, productCode, productName: productCode, productGroup: productCode.startsWith("T") ? "چای" : "دمنوش", qty, costValue, center });

const base = {
  products: [
    { productCode: "T1", productName: "چای ۱", productGroup: "چای", qty: 900, amount: 900_000, lastSaleDate: "1405/07/17", daysSinceLastSale: 0 },
    { productCode: "T2", productName: "چای ۲", productGroup: "چای", qty: 90, amount: 90_000, lastSaleDate: "1405/07/10", daysSinceLastSale: 7 },
    { productCode: "D1", productName: "دمنوش ۱", productGroup: "دمنوش", qty: 0, amount: 0, lastSaleDate: "1405/02/01", daysSinceLastSale: 160 },
  ],
  centerSales: [
    { center: "فروشگاه آرمیتاژ", productCode: "T1", qty: 450 },
    { center: "فروشگاه سجاد", productCode: "T1", qty: 450 },
  ],
  centers: ["فروشگاه آرمیتاژ", "فروشگاه سجاد", "هورکا"],
  windowDays: 90,
};

test("وضعیت پوشش با آستانه‌ها", () => {
  assert.equal(coverageStatus(0, 5).status, "بدون موجودی");
  assert.equal(coverageStatus(10, 0).status, "رسوب (بدون فروش)");
  assert.equal(coverageStatus(30, 5).status, "نیاز به شارژ فوری");
  assert.equal(coverageStatus(1000, 5).status, "دپو (بیش از ۹۰ روز)");
});

test("نام انبار به مرکز فروش وصل می‌شود و ابهام حدس زده نمی‌شود", () => {
  assert.equal(matchCenter("انبار فروشگاه آرمیتاژ", base.centers, null), "فروشگاه آرمیتاژ");
  assert.equal(matchCenter("آرمیتاژ", base.centers, null), "فروشگاه آرمیتاژ");
  assert.equal(matchCenter("انبار مرکزی", base.centers, null), null);
  assert.equal(matchCenter("هر چی", base.centers, "فروشگاه سجاد"), "فروشگاه سجاد");
  assert.equal(matchCenter("انبار مرکزی", [...base.centers, "دفتر مرکزی مهر ثمین"], null), null);
  assert.equal(matchCenter("انبار فروشگاه آرمیتاژ", base.centers, null, true), null);
});

test("پوشش، رسوب، جابه‌جایی و ABC", () => {
  const result = analyzeStock({
    ...base, valueBasis: "sale",
    stock: [row("انبار مرکزی", "T1", 500), row("انبار فروشگاه آرمیتاژ", "T1", 2), row("انبار فروشگاه سجاد", "T1", 400), row("انبار مرکزی", "D1", 50)],
  });
  // T1: ۹۰۲ عدد / ۱۰ در روز = ۹۰٫۲ روز
  const t1 = result.coverage.overstocked.find((r) => r.code === "T1");
  assert.equal(t1?.status, "دپو (بیش از ۹۰ روز)");
  // T2 فروش دارد ولی در انبار نیست
  assert.equal(result.coverage.statusSummary.find((s) => s.status === "بدون موجودی")?.count, 1);
  // D1 ۱۶۰ روز بدون فروش → رسوب
  assert.deepEqual(result.dead.map((d) => d.code), ["D1"]);
  // آرمیتاژ روزی ۵ می‌فروشد و ۲ دارد → از انبار مرکزی (اولویت) تا ۳۰ روز پوشش: ۱۴۸
  const move = result.transfers.find((t) => t.to === "انبار فروشگاه آرمیتاژ");
  assert.equal(move?.from, "انبار مرکزی");
  assert.equal(move?.qty, 148);
  // ABC: T1 ۹۰٪ فروش → A
  assert.equal(result.abc.pareto[0].cls, "A");
  assert.equal(result.abc.classes.find((c) => c.cls === "بدون فروش")?.productCount, 1);
  assert.equal(result.valueBasis, "sale");
});

test("بهای تمام‌شده فقط با مجوز استفاده می‌شود", () => {
  const stock = [row("انبار مرکزی", "T1", 10, 5000)];
  assert.equal(analyzeStock({ ...base, stock, valueBasis: "cost" }).summary.totalValue, 5000);
  // بدون مجوز: ۱۰ × میانگین قیمت فروش (۱۰۰۰)
  assert.equal(analyzeStock({ ...base, stock, valueBasis: "sale" }).summary.totalValue, 10_000);
});
