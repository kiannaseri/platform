import type { Category, Evidence, MarketProduct } from "./marketData";

export const teaShopBrand = "تیشاپ";
export const surveyDate = "2026-12-06";
export const source = (title: string, url: string, date = surveyDate, note?: string): Evidence => ({ title, url, date, note });
const kitline = (brand: string) => source("کیت‌لاین · فهرست برند", `https://kitline.com/brand/${brand}/`, surveyDate,
  "مشاهدهٔ نسخهٔ در دسترس در روز بررسی. مبلغ اولِ درج‌شده ثبت شده است. قیمت نهایی و موجودی در صفحهٔ فروشنده بررسی شود.");

export const segments = {
  horeca: "چای و دمنوش تخصصی / هورکا",
  herbal: "دمنوش بسته‌بندی و تخصصی",
  retail: "چای خرده‌فروشی",
} as const;
export type Segment = keyof typeof segments;
type Competitor = { brand: string; segment: Segment; position: string; implication: string; sources: Evidence[] };

export const competitors: Competitor[] = [
  { brand: "تی‌استودیو", segment: "horeca", position: "دمنوش‌های ترکیبی فله و چای تخصصی. بسته‌های ۵۰۰ گرمی در همان کانال فروش تیشاپ دیده می‌شوند.", implication: "قیمت هر وعده، حداقل سفارش و پذیرش طعم در منوی کافه را کنار تیشاپ بسنجید.", sources: [kitline("teastudio")] },
  { brand: "مومنتی", segment: "horeca", position: "دمنوش‌های ترکیبی با نام‌گذاری منویی و بسته‌های ۲۰۰ و ۲۵۰ گرمی در فروشگاه تخصصی کافه.", implication: "بستهٔ کوچک‌تر می‌تواند برای نمونه‌گیری و سفارش اول کم‌ریسک باشد. نرخ تبدیل نمونه به سفارش را بسنجید.", sources: [kitline("momenti")] },
  { brand: "تیرینک", segment: "horeca", position: "دمنوش فله، چای بلومینگ و ماسالا در فهرست هورکا. تعدادی از نمونه‌های دیده‌شده ناموجودند.", implication: "در مقایسهٔ تنوع، محصول فعال و محصول فهرست‌شده را جدا بسنجید.", sources: [kitline("tearink")] },
  { brand: "دوور", segment: "horeca", position: "کاتالوگ مستقیم برند شامل بلِندهای اختصاصی، دمنوش گیاهی و چای سیاه است.", implication: "ترکیب، شفافیت مشخصات و تجربهٔ حسی را در آزمون کور مقایسه کنید.", sources: [source("فهرست رسمی دوور", "https://dever.ir/products/"), source("کاتالوگ دوور", "https://dever.ir/wp-content/uploads/2023/07/digital-catalogue-1.pdf")] },
  { brand: "دمینوش", segment: "horeca", position: "فروش مستقیم گیاهان و ترکیب‌های کارگاهی با گزینهٔ تولید و بسته‌بندی برای فروشگاه.", implication: "سفارشی‌سازی طعم و بسته‌بندی را برای مشتریان سازمانی مقایسه کنید.", sources: [source("فروشگاه و خدمات رسمی دمینوش", "https://www.daminosh.com/")] },
  { brand: "مهرگیاه", segment: "herbal", position: "دمنوش کیسه‌ای تک‌گیاه و ترکیبی، از جمله زعفرانی و چای سبز و لیمو.", implication: "در خرده‌فروشی با شاخص قیمت هر تی‌بگ و وضوح ترکیبات مقایسه شود.", sources: [source("فاموزون · دمنوش زعفرانی مهرگیاه", "https://www.famozon.com/mehrgyah-saffron-mixed-tea/"), source("سبد مهرگیاه در آجیلباز", "https://ajilbaz.com/product-category/tea-honey/herablteas/herbal-mehregia/")] },
  { brand: "نیوشا", segment: "herbal", position: "سبد نوشیدنی گیاهی و چای ترکیبی با حضور در فروشگاه‌های تخصصی برند.", implication: "تفاوت پیام بازاریابی و مشخصات روی لیبل را بررسی کنید. ادعاهای سلامت نیازمند شاهد مستقل‌اند.", sources: [source("فهرست فروشندهٔ نیوشا در ایران", "https://damniusha.ir/blog/product-brand/newsha/"), source("فروشگاه نیوشا", "https://fee-www.newshadrinks.com/")] },
  { brand: "سحرخیز", segment: "herbal", position: "دمنوش ترکیبی و زعفرانی در بسته‌های کوچک، با حضور در کانال خشکبار و زعفران.", implication: "ترکیب و وزن هر کیسه را برای مقایسهٔ نوشیدنی زعفرانی و هدیه بررسی کنید.", sources: [source("آجیلباز · توت‌ها و چای ترش", "https://ajilbaz.com/shop/tea-honey/herablteas/herbal-saharkhiz/%D8%AF%D9%85%D9%86%D9%88%D8%B4-%D8%AA%D9%88%D8%AA-%D9%87%D8%A7-%D9%88-%DA%86%D8%A7%DB%8C-%D8%AA%D8%B1%D8%B4/")] },
  { brand: "گل‌کوه", segment: "herbal", position: "دمنوش‌های تک‌گیاه کیسه‌ای از جمله بابونه و نعناع فلفلی در عرضهٔ آنلاین دیده می‌شوند.", implication: "محصولات تک‌جزء را با بلِندهای پرمیوم در یک شاخص کیفیت یا قیمت ادغام نکنید.", sources: [source("مارکت‌بان · دمنوش بابونه ۱۵ عددی", "https://www.marketban.com/product/mkb-8000025963215/"), source("مشخصات نمونهٔ نعناع فلفلی", "https://moqayese.com/food-beverages/golkooh-peppermint-tea-bags-15-count")] },
  { brand: "رستنی", segment: "herbal", position: "گروه رحمانی دمنوش فلهٔ تک‌طعم و گروه‌های ترکیبی را در کاتالوگ برند ثبت کرده است.", implication: "رقیب در دمنوش بسته‌بندی و منبع لزوم بررسی هم‌پوشانی در گیاهان تک‌جزء.", sources: [source("کاتالوگ گروه رحمانی", "https://www.rahmanigroup.com/fa/wp-content/uploads/2025/07/B2C-Fr-100.pdf#page=33")] },
  { brand: "دکتر بیز", segment: "herbal", position: "دمنوش و چای ترکیبی در کانال فروش تخصصی و با قالب‌هایی مانند دمنوش قاشقی عرضه می‌شود.", implication: "قالب سرو و قیمت هر مصرف را جدا از دمنوش فله مقایسه کنید.", sources: [source("بیزما · ردهٔ چای و دمنوش", "https://bizma.ir/category-tea-and-herbal-tea")] },
  { brand: "گلستان", segment: "retail", position: "چای سیاه، ارل‌گری و دمنوش تک‌گیاه کیسه‌ای در سبد عرضهٔ عمومی برند.", implication: "خط مبنای مقایسه در فروش انبوه و بستهٔ مصرف خانگی. بررسی پوشش شهری به دادهٔ توزیع نیاز دارد.", sources: [source("کاتالوگ عرضهٔ برند گلستان", "https://www.iranco.com/brands/golestan"), source("دمنوش بابونه ۲۰ عددی", "https://iranco.com/products/golestan-chamomile-herbal-tea-bags-20")] },
  { brand: "شهرزاد", segment: "retail", position: "چای کلاسیک و چای سیاه معطر ارل‌گری یا هل‌دار در بستهٔ خانوار.", implication: "نقطهٔ قیاس برای قیمت چای عطری خرده‌فروشی و تفاوت شکل بسته.", sources: [source("قیمت و مشخصات نمونهٔ هل‌دار", "https://chocofarangi.ir/products/shahrzad-cardamom-flavoured-tea-454g")] },
  { brand: "شاهسوند", segment: "retail", position: "ترکیبی از چای معطر فله، چای کیسه‌ای و ماسالا در دادهٔ مشاهده‌شده.", implication: "ورود هم‌زمان در چند قالب مصرف، تنوع سبد تیشاپ را در خرده‌فروشی به چالش می‌کشد.", sources: [source("نمونهٔ ماسالا در دیجی‌کالا", "https://www.digikala.com/product/dkp-2156019/")] },
  { brand: "شاهپسند", segment: "retail", position: "نمونهٔ چای شکسته با عنوان منشأ لاهیجان در کانال آنلاین.", implication: "برای چای روزمره، ادعای منشأ و قیمت هم‌وزن ارزش مقایسه دارد.", sources: [source("نمونهٔ عرضهٔ دیجی‌کالا", "https://www.digikala.com/product/dkp-19628254/")] },
  { brand: "دوغزال", segment: "retail", position: "چای ساده، طعم‌دار و دمنوش در فهرست رسمی ایران. ارل‌گری سیلان در بازار خرده‌فروشی ایران دیده می‌شود.", implication: "در مقایسهٔ ارل‌گری، نوع برگ، مشخصات ترنج و قیمت هر ۱۰۰ گرم را همزمان بررسی کنید.", sources: [source("سایت رسمی دوغزال ایران", "https://doghazal.ir/"), source("نمونهٔ ارل‌گری در فروشگاه ایران", "https://chocofarangi.ir/products/do-ghazal-earl-grey-tea-500g")] },
  { brand: "محمود", segment: "retail", position: "چای سیلان در عرضهٔ خرده‌فروشی ایران و سبد جهانی چای سیاه و معطر.", implication: "مرجع قیمت چای سیلان خانواده. حضور در یک فروشگاه مبنای برآورد فروش یا سهم بازار نیست.", sources: [source("صفحهٔ عرضه در ایران", "https://teafy.ir/products/mahmood-ceylon-tea-500g-box"), source("کاتالوگ رسمی محمود", "https://www.mahmoodtea.com/MahmoodTea_Catalogue.pdf")] },
  { brand: "احمد", segment: "retail", position: "چای سیاه ارل‌گری و تنوع چای وارداتی در فهرست فروشندهٔ ایرانی.", implication: "محصولات روزمره و بسته‌های پرمیوم را جداگانه مقایسه کنید.", sources: [source("فهرست عرضهٔ برند احمد در ایران", "https://teafy.ir/brand/ahmad")] },
  { brand: "Twinings", segment: "retail", position: "کیسه‌ای و چای معطر در فهرست فروشندهٔ ایران.", implication: "برای قیاس محصول وارداتی در ایران فقط قیمت عرضهٔ داخلی را وارد تحلیل کنید.", sources: [source("فهرست عرضهٔ توینینگز در ایران", "https://teafy.ir/brand/twinings")] },
  { brand: "العطور", segment: "retail", position: "ارل‌گری سیلان در بستهٔ ۲۰۰ گرمی و فروشگاه داخلی تخصصی.", implication: "کیفیتِ ظاهری بسته و قیمت هم‌وزن را جدا مقایسه کنید.", sources: [source("محصول در فروشگاه ایران", "https://chocofarangi.ir/products/al-otuor-ceylon-earl-grey-tea-200g")] },
  { brand: "تی‌فای", segment: "retail", position: "فروشگاه تخصصی و برچسب عرضهٔ خود برای چای ایرانی و محصولات منتخب.", implication: "بسته‌بندی، نام مبدأ و امکان ارسال را به‌عنوان شکل متفاوتی از فروش مستقیم بسنجید.", sources: [source("سبد اختصاصی تی‌فای", "https://teafy.ir/brand/teafy")] },
  { brand: "دبش", segment: "retail", position: "نمونهٔ ارل‌گری ۵۰۰ گرمی در فهرست مقایسهٔ کالای ایرانی دیده می‌شود.", implication: "فعال‌بودن عرضه و قیمت قابل خرید هنوز در نمونه تثبیت نشده است.", sources: [source("ناریکس · فهرست ارل‌گری دبش", "https://nariix.com/خرید/چای-سیاه/pid_10265041/چای-ارل-گری-دبش-مقدار-۵۰۰-گرم/")] },
  { brand: "Original Karak", segment: "horeca", position: "چای کرک فوری یک‌کیلویی در عرضهٔ ایران. در ردهٔ نوشیدنی فوری رقابت دارد.", implication: "فوری و فلهٔ دم‌کردنی دو روش سرو با هزینه و حاشیهٔ متفاوت دارند.", sources: [source("مشخصات محصول در ایران", "https://chocofarangi.ir/products/original-karak-cardamom-flavour-1kg")] },
];

type ProductRow = [id: string, brand: string, name: string, category: Category, grams: number, amount?: number];
const horecaRows: [ProductRow, string][] = [
  [["ts-night-100", teaShopBrand, "راز شب", "herbal-loose", 100, 952000], "teashop"],
  [["ts-night-400", teaShopBrand, "راز شب", "herbal-loose", 400, 3240000], "teashop"],
  [["ts-romance-100", teaShopBrand, "شب عاشقی", "herbal-loose", 100, 521000], "teashop"],
  [["ts-royal-600", teaShopBrand, "رویال", "herbal-loose", 600, 1970000], "teashop"],
  [["ts-creation-200", teaShopBrand, "آفرینش", "herbal-loose", 200, 950000], "teashop"],
  [["ts-creation-600", teaShopBrand, "آفرینش", "herbal-loose", 600, 2548000], "teashop"],
  [["ts-jewel-100", teaShopBrand, "جوهر الملوک", "herbal-loose", 100, 1159000], "teashop"],
  [["studio-special", "تی‌استودیو", "مخصوص", "herbal-loose", 500, 1950000], "teastudio"],
  [["studio-sun", "تی‌استودیو", "آفتاب", "herbal-loose", 500, 1440000], "teastudio"],
  [["studio-shiraz", "تی‌استودیو", "شیراز", "herbal-loose", 500, 1150000], "teastudio"],
  [["studio-creation", "تی‌استودیو", "آفرینش", "herbal-loose", 500, 1040000], "teastudio"],
  [["studio-berry", "تی‌استودیو", "میکس بری", "herbal-loose", 500, 1050000], "teastudio"],
  [["momenti-lavender", "مومنتی", "لوندر دریم", "herbal-loose", 250, 850000], "momenti"],
  [["momenti-lemongrass", "مومنتی", "لمون گرس جینجر", "herbal-loose", 250, 800000], "momenti"],
  [["momenti-vanilla", "مومنتی", "گلدن وانیلا", "herbal-loose", 200, 725000], "momenti"],
  [["tearink-apple", "تیرینک", "اپل مون · ناموجود در مشاهده", "herbal-loose", 300], "tearink"],
  [["tearink-masala", "تیرینک", "ماسالا اسپایسی · ناموجود در مشاهده", "instant", 1000], "tearink"],
];

const horecaProducts: MarketProduct[] = horecaRows.map(([[id, brand, name, category, grams, amount], slug]) => ({
  id, brand, name, category, grams, market: "IR", channel: "retailer", seller: "کیت‌لاین",
  source: kitline(slug), ...(amount === undefined ? {} : { price: { amount, currency: "IRT", kind: "offer" } }),
}));

export const iranProducts: MarketProduct[] = [...horecaProducts,
  { id: "doghazal-earl", brand: "دوغزال", name: "ارل‌گری", category: "earl-grey", grams: 500, market: "IR", channel: "retailer", seller: "شوکوفرنگی",
    origin: "سیلان، طبق مشخصات فروشنده", price: { amount: 1690000, currency: "IRT", kind: "offer" },
    source: source("شوکوفرنگی · صفحهٔ محصول", "https://chocofarangi.ir/products/do-ghazal-earl-grey-tea-500g", "2026-11-27") },
  { id: "mehr-saffron", brand: "مهرگیاه", name: "دمنوش مخلوط زعفرانی", category: "herbal-bag", grams: 0, bags: 20, market: "IR", channel: "retailer", seller: "فاموزون",
    package: "۲۰ تی‌بگ", ingredients: "دمنوش ترکیبی زعفرانی طبق عنوان فروشنده", price: { amount: 380000, currency: "IRT", kind: "offer" },
    source: source("فاموزون · صفحهٔ محصول", "https://www.famozon.com/mehrgyah-saffron-mixed-tea/") },
  { id: "golestan-chamomile", brand: "گلستان", name: "بابونه", category: "herbal-bag", grams: 0, bags: 20, market: "IR", channel: "retailer", seller: "ایران‌کو",
    ingredients: "بابونه طبق مشخصات کاتالوگ", package: "۲۰ تی‌بگ", source: source("ایران‌کو · صفحهٔ محصول", "https://iranco.com/products/golestan-chamomile-herbal-tea-bags-20") },
  { id: "golestan-hibiscus", brand: "گلستان", name: "چای ترش", category: "herbal-bag", grams: 0, bags: 20, market: "IR", channel: "retailer", seller: "ایران‌کو",
    ingredients: "چای ترش طبق مشخصات کاتالوگ", package: "۲۰ تی‌بگ", source: source("ایران‌کو · صفحهٔ محصول", "https://iranco.com/products/golestan-hibiscus-sour-tea-bags-20pcs") },
  { id: "mahmood-black", brand: "محمود", name: "چای سیلان", category: "black", grams: 500, market: "IR", channel: "retailer", seller: "تی‌فای",
    origin: "سیلان طبق عنوان فروشنده", source: source("تی‌فای · صفحهٔ عرضه", "https://teafy.ir/products/mahmood-ceylon-tea-500g-box") },
  { id: "ahmad-earl", brand: "احمد", name: "ارل‌گری", category: "earl-grey", grams: 500, market: "IR", channel: "retailer", seller: "تی‌فای",
    source: source("تی‌فای · صفحهٔ عرضه", "https://teafy.ir/products/tea-ahmad-earl-grey-500g") },
  { id: "twinings-iran-bag-earl", brand: "Twinings", name: "ارل‌گری کیسه‌ای", category: "teabag", grams: 0, bags: 50, market: "IR", channel: "retailer", seller: "تی‌فای",
    package: "۵۰ تی‌بگ", price: { amount: 540000, currency: "IRT", kind: "offer" }, source: source("تی‌فای · فهرست عرضهٔ ایران", "https://teafy.ir/brand/twinings") },
];
