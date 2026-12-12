/** Definitions mirror the source-backed report routes; never execute these strings as SQL. */
export function builtinKpiDefinition(path: string, title: string): { tables: string[]; formula: string; baseRows?: boolean } {
  if (["/hr", "/inventory", "/scenario-planner", "/finance", "/marketer-scorecard"].includes(path)) return { tables: [], formula: "ردیابی خودکار این شاخص هنوز تعریف نشده است؛ منبعی حدس زده نمی‌شود." };
  if (path === "/pnl" || /سود|زیان|هزینه|ناخالص/.test(title)) {
    if (/کل هزینه/.test(title)) return { tables: ["pnl_summary"], formula: "بهای تمام‌شده + حقوق و مزایای تعریف‌شده + سایر هزینه‌های تعریف‌شده در Power BI، در آخرین دوره انتخاب‌شده" };
    const key = /فروش ناخالص/.test(title) ? "gross_sales" : /فروش خالص/.test(title) ? "net_sales" : /بهای تمام/.test(title) ? "cogs" : /ناخالص/.test(title) ? "gross_profit" : "net_profit";
    return { tables: ["pnl_summary"], formula: /حاشیه/.test(title) ? "net_profit / net_sales × 100 در آخرین دوره انتخاب‌شده" : /حقوق|پاداش/.test(title) ? "SUM(amount_rial) برای هفت قلم حقوق، بیمه، مزایا و پاداش در آخرین دوره انتخاب‌شده" : /هزینه/.test(title) ? "SUM(amount_rial) WHERE category='هزینه' در آخرین دوره انتخاب‌شده" : `SUM(amount_rial) WHERE item_key='${key}' در آخرین دوره انتخاب‌شده` };
  }
  if (path === "/receivables" || /مطالبات|وصول|DSO|پرداخت/i.test(title)) {
    if (/پرریسک/.test(title)) return { tables: ["receivables"], formula: "COUNT(customer_code) پس از تجمیع مشتری، با MAX(debt_age_days)>60", baseRows: true };
    if (/بدهکار/.test(title) && !/تمرکز/.test(title)) return { tables: ["receivables"], formula: "COUNT(DISTINCT customer_code) روی ردیف‌های دوره انتخاب‌شده", baseRows: true };
    if (/وزنی|موزون|DSO/i.test(title)) return { tables: ["receivables"], formula: "SUM(debt_age_days × amount_unpaid) / SUM(amount_unpaid)؛ تقسیم بر صفر تعریف نمی‌شود" };
    const formula = /نرخ وصول/.test(title) ? "SUM(amount_paid) / SUM(invoice_net_amount) × 100" : /وزنی|موزون|DSO/i.test(title) ? "SUM(debt_age_days × amount_unpaid) / SUM(amount_unpaid) برای مانده مثبت" : /سهم سررسید/.test(title) ? "SUM(amount_unpaid WHERE collection_delay_days>0) / SUM(amount_unpaid) × 100" : /سررسید/.test(title) ? "SUM(amount_unpaid WHERE collection_delay_days>0)" : /تمرکز/.test(title) ? "مانده پنج بدهکار اول / کل مانده × 100" : /مشتری/.test(title) ? "تعداد مشتری یکتا با مانده مثبت؛ پرریسک طبق سن و مبلغ در گزارش مطالبات" : "SUM(amount_unpaid)";
    return { tables: ["receivables"], formula };
  }
  if (path === "/customer-club") {
    const formula = /فروش باشگاه/.test(title) ? "SUM(net_sales) روی ردیف‌های گزارش باشگاه در دامنه انتخاب‌شده" : /ارزش فاکتور/.test(title) ? "SUM(net_sales) / COUNT(DISTINCT invoice_key)" : /اعتبار/.test(title) ? "SUM(credit_earned-credit_used) از آخرین snapshot هر مشتری" : /Golden/.test(title) ? "تعداد مشتری با points_earned>=2000 / کل مشتریان × 100" : /چندفروشگاهی/.test(title) ? "تعداد مشتری با COUNT(DISTINCT center)>1" : /نگهداشت/.test(title) ? "تعداد مشتری با recency_days<=60 / کل مشتریان × 100" : /تکرار/.test(title) ? "تعداد مشتری با COUNT(DISTINCT invoice_key)>=2 / کل مشتریان × 100" : "COUNT(DISTINCT customer_code)";
    return { tables: ["club_lines"], formula, baseRows: true };
  }
  if (path === "/targets") return { tables: ["targets", "sales_lines"], formula: /ردیف.*بیش/.test(title) ? "تعداد ردیف‌های actualQty>=over_target_qty با over_target_qty>0" : /ردیف.*محقق/.test(title) ? "تعداد ردیف‌های وضعیت محقق‌شده یا بیش‌ازهدف، طبق آستانه‌های target_qty و over_target_qty" : /تحقق/.test(title) ? "SUM(actualQty هم‌دوره و هم‌گروه هر entity و target_type) / SUM(target_qty) × 100" : /باقی|فاصله/.test(title) ? "MAX(0,SUM(target_qty)-SUM(actualQty))" : /تارگت|هدف/.test(title) ? "SUM(target_qty) مطابق نوع، مسئول، گروه و دوره" : "SUM(actualQty) برای کلیدهای entity+group+year+month متناظر با تارگت", baseRows: true };
  if (path === "/forecast") return { tables: ["sales_lines"], formula: "فروش ماه‌های کامل → ترکیب روند اخیر و کل با مجموع مراکز → پیش‌بینی واقعی → رشد مرکب تورم برای مبلغ اسمی؛ تعداد مستقل با میانگین سه ماه کامل قبل", baseRows: true };
  let formula = /رشد فروش/.test(title) ? "(فروش آخرین دوره موجود - فروش دوره موجود قبلی) / ABS(فروش دوره موجود قبلی) × 100"
    : /مرکز فروش اول/.test(title) ? "مرکز با بیشترین SUM(net_amount یا qty مطابق مبنای انتخابی)"
    : /تعدادی|تعداد قلم|میانگین قلم|میانگین تعداد/.test(title) ? (/میانگین/.test(title) ? "SUM(qty) / COUNT(DISTINCT invoice_key)" : "SUM(qty) از ستون مقدار")
    : /ارزش|AOV|میانگین مبلغ/.test(title) ? "SUM(net_amount) / COUNT(DISTINCT invoice_key)"
      : /سرانه/.test(title) ? "SUM(net_amount) / 13"
        : /وابستگی|سهم.*مشتری/.test(title) ? "فروش پنج مشتری اول کانال یا دوره / فروش کل همان دامنه × 100"
          : /تکرار|بازگشت/.test(title) ? "تعداد مشتری با حداقل دو فاکتور / کل مشتریان دوره × 100"
            : /چندمحصول/.test(title) ? "تعداد فاکتور با حداقل دو محصول یکتا / کل فاکتورها × 100"
              : /بین.?گروهی/.test(title) ? "تعداد فاکتور با حداقل دو گروه کالا / کل فاکتورها × 100"
                : /فاکتور|سبد|سفارش/.test(title) && !/فروش/.test(title) ? "COUNT(DISTINCT invoice_key)"
                  : /رشد مشتری/.test(title) ? "(مشتریان جدید آخرین ماه - مشتریان جدید ماه قبل) / مشتریان جدید ماه قبل × 100؛ اولین خرید از کل تاریخچه"
                    : /فعال|غیرفعال|پایان کار/.test(title) ? "تعداد مشتری یکتا مطابق فهرست پایان‌کار و آستانه بیش از ۶۰ روز از آخرین خرید"
                      : /مشتری/.test(title) ? "COUNT(DISTINCT customer_code)" : "SUM(net_amount) از ستون خالص فروش";
  if (path === "/ecommerce") formula += "؛ فقط center='e-commerce'";
  if (path === "/customers-horeca") formula += "؛ فقط center='هورکا'";
  return { tables: ["sales_lines"], formula, baseRows: /مشتری|تکرار|سبد|بین.?گروهی/.test(title) };
}
