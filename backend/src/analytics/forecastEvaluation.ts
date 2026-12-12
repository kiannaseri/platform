import type Database from "better-sqlite3";
import { jalaaliMonthLength } from "jalaali-js";

/** Conservative cutoff: partial or nearly complete months must not score forecasts. */
export function completedForecastMonth(maxDate: string) {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(maxDate);
  if (!match) throw new Error("تاریخ فروش برای ارزیابی پیش‌بینی معتبر نیست.");
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText); const month = Number(monthText); const day = Number(dayText);
  if (month < 1 || month > 12 || day < 1 || day > jalaaliMonthLength(year, month)) throw new Error("تاریخ فروش برای ارزیابی پیش‌بینی معتبر نیست.");
  if (day === jalaaliMonthLength(year, month)) return { year, month };
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export interface ForecastPoint { year: number; month: number; nominal: number; real: number; nominalLow: number; nominalHigh: number }
export interface ForecastActual { year: number; month: number; amount: number; qty: number }

export function forecastErrorMetrics(rows: Array<{ actual: number; predicted: number }>) {
  if (!rows.length) return { count: 0, mae: null, wapePct: null, mapePct: null };
  const absolute = rows.reduce((sum, row) => sum + Math.abs(row.predicted - row.actual), 0);
  const actual = rows.reduce((sum, row) => sum + Math.abs(row.actual), 0);
  const nonzero = rows.filter((row) => row.actual !== 0);
  return { count: rows.length, mae: absolute / rows.length, wapePct: actual ? absolute / actual * 100 : null, mapePct: nonzero.length ? nonzero.reduce((sum, row) => sum + Math.abs((row.predicted - row.actual) / row.actual), 0) / nonzero.length * 100 : null };
}

export function createForecastArchive(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS forecast_archive(id INTEGER PRIMARY KEY AUTOINCREMENT,data_version TEXT NOT NULL,origin_seq INTEGER NOT NULL,target_seq INTEGER NOT NULL,horizon INTEGER NOT NULL,parameters_json TEXT NOT NULL,nominal REAL NOT NULL,real REAL NOT NULL,quantity REAL,low REAL,high REAL,created_at TEXT NOT NULL,UNIQUE(data_version,target_seq,parameters_json))`);
  return {
    record(input: { dataVersion: string; origin: { year: number; month: number }; parameters: Record<string, number>; points: ForecastPoint[]; quantityForecast: number[] }) {
      const stmt = db.prepare(`INSERT OR IGNORE INTO forecast_archive(data_version,origin_seq,target_seq,horizon,parameters_json,nominal,real,quantity,low,high,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
      db.transaction(() => { input.points.forEach((point, index) => stmt.run(input.dataVersion, input.origin.year * 12 + input.origin.month, point.year * 12 + point.month, index + 1, JSON.stringify(input.parameters), point.nominal, point.real, input.quantityForecast[index] ?? null, point.nominalLow, point.nominalHigh, new Date().toISOString())); })();
    },
    evaluate(actuals: ForecastActual[], lastCompleteSeq: number) {
      const actualByPeriod = new Map(actuals.map((row) => [row.year * 12 + row.month, row]));
      const snapshots = db.prepare("SELECT * FROM forecast_archive ORDER BY created_at DESC,id DESC LIMIT 300").all() as Array<{ id: number; data_version: string; origin_seq: number; target_seq: number; horizon: number; nominal: number; real: number; quantity: number | null; low: number; high: number; created_at: string; parameters_json: string }>;
      const rows = snapshots.map((row) => {
        const actual = row.target_seq <= lastCompleteSeq ? actualByPeriod.get(row.target_seq) : undefined;
        const assumptions = JSON.parse(row.parameters_json) as { inflationPct: number };
        const inflationFactor = (1 + assumptions.inflationPct / 100) ** (row.horizon / 12);
        const year = Math.floor((row.target_seq - 1) / 12); const month = row.target_seq - year * 12;
        return { id: row.id, dataVersion: row.data_version, originSeq: row.origin_seq, period: `${year}/${String(month).padStart(2, "0")}`, horizon: row.horizon, predictedNominal: row.nominal, predictedReal: row.real, predictedQty: row.quantity, actualNominal: actual?.amount ?? null, actualReal: actual ? actual.amount / inflationFactor : null, actualQty: actual?.qty ?? null, absoluteError: actual ? Math.abs(row.nominal - actual.amount) : null, errorPct: actual?.amount ? (row.nominal - actual.amount) / Math.abs(actual.amount) * 100 : null, withinBand: actual ? actual.amount >= row.low && actual.amount <= row.high : null, createdAt: row.created_at };
      });
      // Evaluate one latest-issued forecast per origin/target/horizon, not every
      // slider change as an independent observation.
      const seen = new Set<string>();
      const evaluated = rows.filter((row) => {
        const key = `${row.originSeq}:${row.period}:${row.horizon}`;
        if (row.actualNominal === null || seen.has(key)) return false;
        seen.add(key); return true;
      });
      return { rows, nominal: forecastErrorMetrics(evaluated.map((row) => ({ actual: row.actualNominal!, predicted: row.predictedNominal }))), quantity: forecastErrorMetrics(evaluated.filter((row) => row.predictedQty !== null).map((row) => ({ actual: row.actualQty!, predicted: row.predictedQty! }))), coveragePct: evaluated.length ? evaluated.filter((row) => row.withinBand).length / evaluated.length * 100 : null, note: "پیش‌بینی‌ها بدون داده ماه هدف ساخته شده‌اند و فقط با ماه‌های کامل داده فعلی سنجیده می‌شوند؛ ارزش واقعی با فرض تورم همان پیش‌بینی محاسبه شده و شاخص قیمت رسمی نیست." };
    },
  };
}

/** Rolling holdout: every prediction sees only preceding months. */
export function quantityBacktest(history: ForecastActual[]) {
  const sorted = [...history].sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));
  const rows = sorted.slice(3).flatMap((actual, index) => {
    const preceding = sorted.slice(index, index + 3);
    const target = actual.year * 12 + actual.month;
    if (!preceding.every((point, offset) => point.year * 12 + point.month === target - 3 + offset)) return [];
    return [{ period: `${actual.year}/${actual.month}`, actual: actual.qty, predicted: preceding.reduce((sum, point) => sum + point.qty, 0) / 3 }];
  });
  return { model: "میانگین سه ماه قبل — آزمون تاریخی بدون مشاهده آینده", rows, ...forecastErrorMetrics(rows) };
}
