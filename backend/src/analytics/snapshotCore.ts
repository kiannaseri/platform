import type Database from "better-sqlite3";
import type { AnalyticsSnapshot } from "./presentation";

interface SalesPeriodRow { year: number; month: number; value: number; invoiceCount: number }
interface PnlRow { monthSeq: number; itemKey: string; amount: number }

function periodLabel(year: number, month: number): string {
  return `${year}/${String(month).padStart(2, "0")}`;
}

export function gatherAnalyticsSnapshotFromDb(db: Database.Database, generatedAt = new Date().toISOString()): AnalyticsSnapshot {
  const salesMonthly = db.prepare(`
    SELECT year_jalali AS year, month_num AS month,
           SUM(net_amount) AS value, COUNT(DISTINCT invoice_key) AS invoiceCount
    FROM sales_lines GROUP BY year_jalali, month_num
    ORDER BY year_jalali DESC, month_num DESC LIMIT 6
  `).all() as SalesPeriodRow[];
  salesMonthly.reverse();
  const currentSales = salesMonthly.at(-1) ?? { year: 0, month: 0, value: 0, invoiceCount: 0 };
  const previousSales = salesMonthly.at(-2) ?? { year: 0, month: 0, value: 0, invoiceCount: 0 };

  const receivables = db.prepare(`
    SELECT SUM(amount_unpaid) AS unpaid, SUM(invoice_net_amount) AS invoiced, SUM(amount_paid) AS paid
    FROM receivables
  `).get() as { unpaid: number | null; invoiced: number | null; paid: number | null };

  const pnlRows = db.prepare(`
    SELECT month_seq AS monthSeq, item_key AS itemKey, amount_rial AS amount
    FROM pnl_summary
    WHERE month_seq IN (SELECT month_seq FROM pnl_summary GROUP BY month_seq ORDER BY month_seq DESC LIMIT 2)
  `).all() as PnlRow[];
  const pnlSeqs = [...new Set(pnlRows.map((row) => row.monthSeq))].sort((a, b) => b - a);
  const amountFor = (seq: number | undefined, key: string) =>
    seq === undefined ? 0 : (pnlRows.find((row) => row.monthSeq === seq && row.itemKey === key)?.amount ?? 0);
  const latestSeq = pnlSeqs[0];
  const previousSeq = pnlSeqs[1];
  const netSales = amountFor(latestSeq, "net_sales");
  const netProfit = amountFor(latestSeq, "net_profit");
  const invoiced = receivables.invoiced ?? 0;

  return {
    generatedAt,
    sales: {
      netAmount: currentSales.value ?? 0, previousNetAmount: previousSales.value ?? 0,
      invoiceCount: currentSales.invoiceCount ?? 0,
      monthly: salesMonthly.map((row) => ({ label: periodLabel(row.year, row.month), value: row.value ?? 0 })),
    },
    receivables: {
      unpaidAmount: receivables.unpaid ?? 0,
      collectionRatePct: invoiced > 0 ? ((receivables.paid ?? 0) / invoiced) * 100 : 0,
    },
    pnl: {
      netSales, netProfit, previousNetProfit: amountFor(previousSeq, "net_profit"),
      netMarginPct: netSales !== 0 ? (netProfit / netSales) * 100 : 0,
    },
    finance: { cashBalance: 0, roiPct: 0, budgetAchievementPct: 0 },
    hr: { headcount: 0, monthly: [] },
    inventory: { sellableQty: 0, reservedQty: 0 },
  };
}
