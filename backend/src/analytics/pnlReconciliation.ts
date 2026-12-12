export interface PnlStatementLine { itemKey: string; category: string; amount: number; year: number; month: number }

/** Reconcile supplied statement totals; never rewrite the source's declared profit. */
export function reconcilePnlStatement(rows: readonly PnlStatementLine[]) {
  const periods = new Map<string, PnlStatementLine[]>();
  for (const row of rows) {
    const period = `${row.year}/${String(row.month).padStart(2,"0")}`;
    periods.set(period, [...(periods.get(period) ?? []), row]);
  }
  return [...periods].flatMap(([period, lines]) => {
    const has = (key: string) => lines.some(line => line.itemKey === key);
    if (!["net_sales", "cogs", "gross_profit", "net_profit"].every(has)) return [];
    const total = (key: string) => lines.filter(line => line.itemKey === key).reduce((sum,line)=>sum+line.amount,0);
    const expenses = lines.filter(line => line.category === "هزینه").reduce((sum,line)=>sum+line.amount,0);
    const checks = [
      { code: "gross-profit-bridge", expected: total("net_sales")-Math.abs(total("cogs")), reported: total("gross_profit") },
      { code: "net-profit-bridge", expected: total("gross_profit")-expenses, reported: total("net_profit") },
    ];
    return checks.filter(check => Math.abs(check.expected-check.reported)>1).map(check => ({
      ...check, period, differenceRial: check.expected-check.reported, severity: "warning" as const,
      message: `صورت سود و زیان ${period} تراز نیست؛ ${check.code === "net-profit-bridge" ? "سود ناخالص منهای هزینه‌ها با سود ویژه ثبت‌شده" : "فروش خالص منهای بهای تمام‌شده با سود ناخالص ثبت‌شده"} تطبیق ندارد. ارقام منبع بدون تغییر حفظ شده‌اند و تأیید مالی لازم است.`,
    }));
  });
}

export function reconcilePnlDetail(rows: readonly {period: string; netSales: number; cogs: number; grossProfit: number; allocatedCosts: number; netProfit: number}[]) {
  const problems = new Map<string, {code: string; period: string; affectedRows: number; differenceRial: number; severity: "warning"; message: string}>();
  for (const row of rows) for (const [code,difference] of [
    ["detail-gross-profit-bridge",row.netSales-row.cogs-row.grossProfit],
    ["detail-net-profit-bridge",row.grossProfit-row.allocatedCosts-row.netProfit],
  ] as const) {
    if (Math.abs(difference)<=1) continue;
    const key=`${row.period}:${code}`, previous=problems.get(key);
    problems.set(key,{code,period:row.period,affectedRows:(previous?.affectedRows??0)+1,differenceRial:(previous?.differenceRial??0)+difference,severity:"warning",message:`ستون‌های سود، بهای تمام‌شده یا سهم هزینه در منبع تفصیلی ${row.period} با یکدیگر سازگار نیستند؛ ارقام اصلی حفظ شده‌اند و تأیید مالی لازم است.`});
  }
  return [...problems.values()];
}
