export type Channel = "digikala" | "torob" | "retailer" | "brand";
export type Category = "earl-grey" | "black" | "teabag" | "instant" | "herbal-loose" | "herbal-bag";
export type Currency = "IRT" | "GBP";

export interface Evidence {
  title: string;
  url: string;
  date: string;
  note?: string;
}

export interface MarketProduct {
  id: string;
  brand: string;
  name: string;
  category: Category;
  grams: number;
  market: "IR" | "GB";
  seller?: string;
  bags?: number;
  origin?: string;
  ingredients?: string;
  package?: string;
  channel: Channel;
  price?: { amount: number; currency: Currency; kind: "offer" | "from" };
  rating?: { score: number; count: number };
  sellerCount?: number;
  source: Evidence;
  additional?: Evidence[];
  personal?: boolean;
}

export const categories: Record<Category, string> = {
  "herbal-loose": "دمنوش ترکیبی فله",
  "herbal-bag": "دمنوش کیسه‌ای",
  "earl-grey": "ارل‌گری برگ آزاد",
  black: "چای سیاه ساده",
  teabag: "چای کیسه‌ای",
  instant: "چای فوری",
};

export const channels: Record<Channel, string> = {
  digikala: "دیجی‌کالا", torob: "ترب", retailer: "فروشگاه", brand: "کاتالوگ برند",
};

const monitor = "https://nerkhzan.ir/commodities/category/%DA%86%D8%A7%DB%8C";
function digikala(code: number, syndicated = false): Evidence {
  return syndicated
    ? { title: "ثبت قیمت دیجی‌کالا در نرخ‌زن", url: monitor, date: "2026-12-02", note: "قیمت همان برداشت بازار؛ لینک مستقیم کالا جداگانه درج شده است." }
    : { title: "صفحهٔ کالا در دیجی‌کالا", url: `https://www.digikala.com/product/dkp-${code}/`, date: "2026-12-03", note: "نسخهٔ نمایه‌شدهٔ صفحه در زمان بررسی؛ زمان دقیق ثبت قیمت در صفحه اعلام نشده است." };
}
const itemLink = (code: number): Evidence => ({ title: "صفحهٔ کالا در دیجی‌کالا", url: `https://www.digikala.com/product/dkp-${code}/`, date: "2026-12-03" });
const torobShop: Evidence = { title: "اعتبار فروشنده در ترب", url: "https://torob.com/shop/281424/", date: "2026-12-03", note: "صفحهٔ فروشنده؛ امتیاز آن به کیفیت کالا منتسب نمی‌شود." };

export const products: MarketProduct[] = [
  {
    id: "shahrzad-earl", brand: "شهرزاد", name: "ارل‌گری عطری فله", category: "earl-grey", grams: 400, market: "IR",
    ingredients: "چای سیاه معطر؛ نوع و درصد طعم‌دهنده اعلام نشده", channel: "digikala",
    price: { amount: 1087360, currency: "IRT", kind: "offer" },
    source: digikala(23076604, true), additional: [itemLink(23076604)],
  },
  {
    id: "shahsavand-earl", brand: "شاهسوند", name: "چای سیاه خارجی معطر ارل‌گری", category: "earl-grey", grams: 450, market: "IR",
    ingredients: "چای سیاه معطر؛ مبدأ دقیق برگ در منبع قیمت مشخص نیست", channel: "digikala",
    price: { amount: 1123500, currency: "IRT", kind: "offer" },
    source: digikala(20589939, true), additional: [itemLink(20589939)],
  },
  {
    id: "alotuor-earl", brand: "العطور", name: "چای سیاه سیلان ارل‌گری", category: "earl-grey", grams: 200, market: "IR",
    origin: "برگ و بسته‌بندی سریلانکا، طبق برچسب", ingredients: "چای سیاه سیلان با طعم ارل‌گری، طبق برچسب",
    package: "ظرف پلاستیکی درپیچ", channel: "retailer", price: { amount: 830000, currency: "IRT", kind: "offer" },
    source: { title: "شوکوفرنگی · صفحهٔ کالا", url: "https://chocofarangi.ir/products/al-otuor-ceylon-earl-grey-tea-200g", date: "2026-11-27", note: "تاریخ نمایش قیمت در فروشگاه، ۶ آذر ۱۴۰۵. هزینهٔ ارسال جداست." },
    additional: [torobShop],
  },
  {
    id: "golestan-earl", brand: "گلستان", name: "چای سیاه سیلان شکسته ارل‌گری", category: "earl-grey", grams: 500, market: "IR",
    origin: "برگ سریلانکا و بسته‌بندی ایران، طبق کاتالوگ", ingredients: "چای شکستهٔ سیلان و طعم‌دهندهٔ ترنج، طبق کاتالوگ",
    package: "جعبه با پاکت داخلی متالایز", channel: "brand",
    source: { title: "ایران‌کو · کاتالوگ عرضه", url: "https://iranco.com/products/golestan-earl-grey-tea-500g", date: "2026-12-03", note: "عرضهٔ عمده برای صادرات در کاتالوگ؛ حجم صادرات اعلام نشده است." },
  },
  {
    id: "golestan-black", brand: "گلستان", name: "چای سیاه خارجی ممتاز", category: "black", grams: 500, market: "IR",
    ingredients: "چای سیاه ساده، طبق مشخصات کالا", channel: "digikala",
    price: { amount: 1449000, currency: "IRT", kind: "offer" }, rating: { score: 4.3, count: 20 }, sellerCount: 3,
    source: digikala(19658951),
  },
  {
    id: "shahrzad-black", brand: "شهرزاد", name: "چای کلاسیک", category: "black", grams: 400, market: "IR", channel: "digikala",
    price: { amount: 930000, currency: "IRT", kind: "offer" }, source: digikala(6426663, true), additional: [itemLink(6426663)],
  },
  {
    id: "shahpasand-black", brand: "شاهپسند", name: "چای شکستهٔ بهارهٔ لاهیجان", category: "black", grams: 500, market: "IR",
    origin: "لاهیجان، طبق عنوان کالا", channel: "digikala", price: { amount: 364700, currency: "IRT", kind: "offer" },
    source: digikala(19628254, true), additional: [itemLink(19628254)],
  },
  {
    id: "shahsavand-bag", brand: "شاهسوند", name: "ارل‌گری کیسه‌ای · ۲۵ عدد", category: "teabag", grams: 50, market: "IR",
    package: "۲۵ کیسه", bags: 25, channel: "digikala", price: { amount: 157400, currency: "IRT", kind: "offer" },
    source: digikala(20836009, true), additional: [itemLink(20836009)],
  },
  {
    id: "shahsavand-masala", brand: "شاهسوند", name: "چای ماسالا", category: "instant", grams: 1000, market: "IR",
    channel: "digikala", price: { amount: 1382500, currency: "IRT", kind: "offer" },
    source: digikala(2156019, true), additional: [itemLink(2156019)],
  },
  {
    id: "original-karak", brand: "Original Karak", name: "پودر چای کرک با طعم هل", category: "instant", grams: 1000, market: "IR",
    channel: "torob", price: { amount: 1180000, currency: "IRT", kind: "from" }, sellerCount: 195,
    source: { title: "صفحهٔ محصول در ترب", url: "https://torob.com/p/437d9b02-f078-4ba7-933a-d5958879e2fe/", date: "2026-12-03", note: "کف عرضهٔ آنلاین در نسخهٔ نمایه‌شدهٔ صفحه، قبل از هزینهٔ ارسال." },
    additional: [{ title: "مشخصات محصول در شوکوفرنگی", url: "https://chocofarangi.ir/products/original-karak-cardamom-flavour-1kg", date: "2026-12-03", note: "مرجع تکمیلی برای وزن و مشخصات محصول؛ قیمت فروشنده ممکن است با کف بازار فرق داشته باشد." }],
  },
  {
    id: "twinings-earl", brand: "Twinings", name: "ارل‌گری برگ آزاد", category: "earl-grey", grams: 500, market: "GB",
    ingredients: "چای سیاه و ۱٪ طعم‌دهندهٔ برگاموت، طبق برند", package: "قوطی", channel: "brand",
    price: { amount: 18, currency: "GBP", kind: "offer" },
    source: { title: "فروشگاه رسمی Twinings بریتانیا", url: "https://twinings.co.uk/collections/loose-leaf-tea/products/earl-grey-loose-tea-caddy-500g", date: "2026-12-03", note: "قیمت تخفیفی در نسخهٔ نمایه‌شدهٔ صفحهٔ بریتانیا." },
  },
];

export const brandNotes: Record<string, { position: string; trade: string }> = {
  "گلستان": { position: "در نمونه، هم چای ساده و هم سیلان معطر دارد.", trade: "ارل‌گری ۵۰۰ گرمی در کاتالوگ عرضهٔ صادراتی آمده است. منشأ برگ در کاتالوگ سریلانکا اعلام شده." },
  "شهرزاد": { position: "چای کلاسیک و ارل‌گری برگ آزاد در نمونهٔ دیجی‌کالا دیده می‌شوند.", trade: "حجم تأییدشدهٔ تجاری در منابع این نمونه ثبت نشده است." },
  "شاهسوند": { position: "در نمونهٔ ایران، برگ آزاد معطر، چای کیسه‌ای و ماسالا عرضه می‌شود.", trade: "حجم تأییدشدهٔ تجاری در منابع این نمونه ثبت نشده است." },
  "شاهپسند": { position: "نمونهٔ چای ساده با مبدأ اعلام‌شدهٔ لاهیجان.", trade: "حجم تأییدشدهٔ تجاری در منابع این نمونه ثبت نشده است." },
  "العطور": { position: "چای سیلان در بستهٔ کوچک‌تر و با قیمت واحد بالاتر از سایر ارل‌گری‌های قیمت‌دار این نمونه.", trade: "محصول در فروشگاه ایرانی عرضه شده و طبق برچسب در سریلانکا بسته‌بندی شده است." },
  "Original Karak": { position: "نمونهٔ چای فوری در ترب با چندین فروشندهٔ آنلاین.", trade: "حجم تأییدشدهٔ تجاری در منابع این نمونه ثبت نشده است." },
  Twinings: { position: "مرجع خارجی برای مقایسهٔ ترکیبات و بسته‌بندی ارل‌گری.", trade: "قیمت و محصول از کاتالوگ بریتانیا ثبت شده است." },
};

export type TradeFlow = "imports" | "exports";
export type TradeBasis = "iran" | "mirror";
interface TradePeriod {
  year: number;
  basis: TradeBasis;
  flows: Record<TradeFlow, { total?: [number, number]; partners: [string, number, number][]; source: Evidence }>;
}
function wits(year: number, flow: TradeFlow, mirror = false): Evidence {
  const direction = flow === "imports" ? "Imports" : "Exports";
  const reported = mirror ? (flow === "imports" ? "Exports" : "Imports") : direction;
  return { title: "بانک جهانی WITS · دادهٔ UN Comtrade", date: String(year), url: `https://wits.worldbank.org/trade/comtrade/en/country/${mirror ? "All" : "IRN"}/year/${year}/tradeflow/${reported}/partner/${mirror ? "IRN" : "ALL"}/product/0902` };
}
export const trade: TradePeriod[] = [
  { year: 2023, basis: "iran", flows: {
    imports: { total: [415812050, 65021500], source: wits(2023, "imports"),
      partners: [["هند", 295932680, 44502300], ["سریلانکا", 69746290, 11083100], ["امارات", 24912900, 4606200], ["مناطق آزاد", 9766620, 1850930], ["کنیا", 7238570, 1562710]] },
    exports: { total: [25133420, 21934800], source: wits(2023, "exports"),
      partners: [["امارات", 5587200, 5978170], ["ترکیه", 5407630, 4502770], ["روسیه", 2303370, 1968100], ["ترکمنستان", 2257200, 1731250], ["تاجیکستان", 2095370, 1869180]] },
  } },
  { year: 2022, basis: "iran", flows: {
    imports: { total: [559163810, 101207000], source: wits(2022, "imports"),
      partners: [["هند", 347319060, 61672200], ["سریلانکا", 111093130, 18616700], ["امارات", 45807420, 9708650], ["ترکیه", 23351880, 4490750], ["کنیا", 16418020, 3416080]] },
    exports: { total: [42455300, 34457800], source: wits(2022, "exports"), partners: [] },
  } },
  { year: 2025, basis: "mirror", flows: {
    imports: { source: wits(2025, "imports", true),
      partners: [["سریلانکا", 64552620, 10390500], ["هند", 50594540, 14209700], ["کنیا", 44144930, 20047500], ["کویت", 1566020, 157243], ["اندونزی", 1102220, 622880]] },
    exports: { source: wits(2025, "exports", true),
      partners: [["ترکیه", 6008390, 4911600], ["هند", 2932790, 2595490], ["ازبکستان", 1109040, 1127900], ["آذربایجان", 632170, 138542], ["قزاقستان", 216240, 157765]] },
  } },
];

export const rawTea = {
  source: { title: "بانک جهانی · Pink Sheet دسامبر ۲۰۲۶", url: "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Pink-Sheet-December-2026.pdf#page=1", date: "2026-12-03" },
  months: ["سپتامبر", "اکتبر", "نوامبر"],
  series: [
    { label: "میانگین سه حراج", values: [2.86, 2.88, 2.93] },
    { label: "کلمبو", values: [3.73, 3.75, 3.65] },
    { label: "کلکته", values: [2.53, 2.55, 2.66] },
    { label: "مومباسا", values: [2.30, 2.33, 2.48] },
  ],
};
