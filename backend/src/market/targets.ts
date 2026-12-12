import type { WatchTarget } from "./sourceReader";

const kitline = (id: string, slug: string, name: string): WatchTarget => ({ id, url: `https://kitline.com/product/${slug}/`, name });
export const watchTargets: WatchTarget[] = [
  kitline("ts-royal-600", "دمنوش-رویال-تی-شاپ-۶۰۰-گرمی", "رویال تی شاپ ۶۰۰ گرمی"),
  kitline("ts-night-100", "دمنوش-راز-شب-تی-شاپ-۱۰۰-گرمی", "راز شب تی شاپ ۱۰۰ گرمی"),
  kitline("ts-night-400", "دمنوش-راز-شب-تی-شاپ-۴۰۰-گرمی", "راز شب تی شاپ ۴۰۰ گرمی"),
  kitline("ts-creation-200", "دمنوش-آفرینش-تی-شاپ-۲۰۰-گرمی", "آفرینش تی شاپ ۲۰۰ گرمی"),
  kitline("ts-creation-600", "دمنوش-آفرینش-تی-شاپ-۶۰۰-گرمی", "آفرینش تی شاپ ۶۰۰ گرمی"),
  kitline("studio-sun", "دمنوش-آفتاب-تی-استودیو-۵۰۰-گرمی", "آفتاب تی استودیو ۵۰۰ گرمی"),
  kitline("studio-shiraz", "دمنوش-شیراز-تی-استودیو-۵۰۰-گرمی", "شیراز تی استودیو ۵۰۰ گرمی"),
  kitline("studio-creation", "دمنوش-آفرینش-تی-استودیو-۵۰۰-گرمی", "آفرینش تی استودیو ۵۰۰ گرمی"),
  kitline("momenti-lavender", "دمنوش-لوندر-دریم-مومنتی-۲۵۰-گرمی", "لوندر دریم مومنتی ۲۵۰ گرمی"),
  { id: "doghazal-earl", url: "https://chocofarangi.ir/products/do-ghazal-earl-grey-tea-500g", name: "ارل گری دوغزال ۵۰۰ گرمی" },
  { id: "mehr-saffron", url: "https://www.famozon.com/mehrgyah-saffron-mixed-tea/", name: "دمنوش مخلوط زعفرانی مهرگیاه" },
  { id: "golestan-black", url: "https://www.digikala.com/product/dkp-19658951/", name: "گلستان" },
  { id: "shahrzad-earl", url: "https://www.digikala.com/product/dkp-23076604/", name: "شهرزاد" },
  { id: "shahsavand-bag", url: "https://www.digikala.com/product/dkp-20836009/", name: "شاهسوند" },
  { id: "shahpasand-black", url: "https://www.digikala.com/product/dkp-19628254/", name: "شاهپسند" },
];
