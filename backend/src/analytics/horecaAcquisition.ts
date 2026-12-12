import type Database from "better-sqlite3";
import { jalaaliMonthLength } from "jalaali-js";
import { classifySalesPerson } from "./tshopManagement";

export interface SalesPeriod { year: number; month: number }
export const periodIndex = (year: number, month: number) => year * 12 + month - 1;
export function periodAt(index: number): SalesPeriod {
  return { year: Math.floor(index / 12), month: index % 12 + 1 };
}
export const SALES_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export const acquisitionSource = "گزارش کل فروش یکپارچه.xlsx / گزارش فروش / هورکا";

interface Purchase { code: string; employee: string; year: number; month: number; day: number }
interface CustomerDays { purchases: Purchase[]; first: Purchase[] }
export interface AcquisitionFilters {
  period?: SalesPeriod;
  employees?: string[];
  fromDay?: number;
  toDay?: number;
}
interface AcquisitionCount { buyers: number; newCustomers: number }

function compareDate(a: Purchase, b: Purchase) {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}
function compareName(a: string, b: string) {
  return a.localeCompare(b, "fa-IR") || (a < b ? -1 : a > b ? 1 : 0);
}

export function loadHorecaAcquisition(db: Database.Database) {
  const targetVisitors = db.prepare("SELECT DISTINCT entity FROM main.targets WHERE target_type='visitor' AND entity<>''")
    .all() as { entity: string }[];
  const raw = db.prepare(`
    SELECT DISTINCT TRIM(customer_code) AS code, COALESCE(employee,'') AS employee, year_jalali AS year, month_num AS month,
           invoice_date_jalali AS date
    FROM main.sales_lines
    WHERE center='هورکا' AND invoice_type='فاکتور فروش' AND net_amount>0
      AND TRIM(customer_code) <> '' AND TRIM(customer_code) NOT GLOB '*[^0-9]*'
      AND LTRIM(TRIM(customer_code),'0') NOT IN ('','11111111')
  `).all() as (Omit<Purchase, "day"> & { date: string })[];
  const rows: Purchase[] = raw.map(({ date, ...row }) => ({ ...row, day: Number(date?.split(/[/-]/).at(-1)) }));
  // Target membership is the team denominator in the BI scorecard.
  const employees = (targetVisitors.length
    ? targetVisitors.map(row => row.entity)
    : [...new Set(rows.map(row => row.employee).filter(name => classifySalesPerson(name) === "visitor"))]).sort(compareName);
  const isVisitor = new Set(employees);
  const calendar = new Map<number, CustomerDays>();
  const earliestByCode = new Map<string, Purchase>();
  const firstByCode = new Map<string, Purchase>();

  for (const row of rows) {
    if (!row.year || row.month < 1 || row.month > 12 || !Number.isInteger(row.day) || row.day < 1 || row.day > 31) continue;
    const key = periodIndex(row.year, row.month);
    const entry = calendar.get(key) ?? { purchases: [], first: [] };
    calendar.set(key, entry);
    if (isVisitor.has(row.employee)) entry.purchases.push(row);
    const earliest = earliestByCode.get(row.code);
    if (!earliest || compareDate(row, earliest) < 0) {
      earliestByCode.set(row.code, row);
      firstByCode.delete(row.code);
    }
    if (!isVisitor.has(row.employee) || compareDate(row, earliestByCode.get(row.code)!) !== 0) continue;
    const candidate = firstByCode.get(row.code);
    if (!candidate || compareName(row.employee, candidate.employee) < 0) firstByCode.set(row.code, row);
  }
  for (const first of firstByCode.values()) {
    calendar.get(periodIndex(first.year, first.month))!.first.push(first);
  }

  const count = (index: number, names = employees, from = 1, to = 31): AcquisitionCount => {
    const period = calendar.get(index);
    if (!period || to < from) return { buyers: 0, newCustomers: 0 };
    const selection = new Set(names);
    const within = (row: Purchase) => row.day >= from && row.day <= to && selection.has(row.employee);
    const buyers = new Set(period.purchases.filter(within).map(row => row.code)).size;
    return { buyers, newCustomers: period.first.filter(within).length };
  };
  return { count, employees, calendar };
}

export const acquisitionRate = (counts: AcquisitionCount) => counts.buyers > 0 ? counts.newCustomers / counts.buyers * 100 : null;

export function getHorecaAcquisition(db: Database.Database, filters: AcquisitionFilters = {}) {
  const { count, employees, calendar } = loadHorecaAcquisition(db);
  const names = filters.employees?.length ? filters.employees : employees;
  const keys = [...calendar.keys()].sort((a, b) => a - b);
  const minKey = keys[0] ?? null;
  const latest = keys.at(-1) ?? null;
  const lastDates = latest === null ? [] : db.prepare(`
    SELECT DISTINCT invoice_date_jalali AS date FROM main.sales_lines
    WHERE center='هورکا' AND year_jalali*12+month_num-1=? AND invoice_date_jalali IS NOT NULL
  `).all(latest) as { date: string }[];
  const lastDay = Math.max(0, ...lastDates.map(row => Number(row.date.split(/[/-]/).at(-1)) || 0));
  const selected = filters.period ? periodIndex(filters.period.year, filters.period.month) : latest;
  const fromDay = filters.fromDay ?? 1;
  const dayFiltered = filters.fromDay != null || filters.toDay != null;
  const coverageEnd = (key: number) => {
    const { year, month } = periodAt(key);
    const length = jalaaliMonthLength(year, month);
    return key === latest && lastDay ? Math.min(length, lastDay) : length;
  };
  const insideHistory = (key: number) => minKey !== null && latest !== null && key >= minKey && key <= latest;
  function monthResult(key: number) {
    const period = periodAt(key);
    const toDay = Math.min(filters.toDay ?? 31, coverageEnd(key));
    const daysCompared = dayFiltered || toDay < jalaaliMonthLength(period.year, period.month);
    const previous = insideHistory(key - 1)
      ? count(key - 1, names, fromDay, daysCompared ? Math.min(toDay, coverageEnd(key - 1)) : coverageEnd(key - 1))
      : null;
    const current = count(key, names, fromDay, toDay);
    return {
      ...period, fromDay, toDay, ...current,
      otherBuyers: current.buyers - current.newCustomers,
      ratePct: acquisitionRate(current),
      previousNewCustomers: previous?.newCustomers ?? null,
      growthPct: previous && previous.newCustomers > 0
        ? (current.newCustomers - previous.newCustomers) / previous.newCustomers * 100 : null,
      partial: toDay < coverageEnd(key) || coverageEnd(key) < jalaaliMonthLength(period.year, period.month) || fromDay > 1,
    };
  }

  const trendEnd = selected !== null && latest !== null ? Math.min(selected, latest) : null;
  const trendStart = trendEnd === null || minKey === null ? null : Math.max(minKey, trendEnd - 11);
  const trend = trendStart === null || trendEnd === null ? [] : Array.from({ length: trendEnd - trendStart + 1 }, (_, i) => monthResult(trendStart + i));
  const period = selected !== null ? periodAt(selected) : null;
  return {
    source: acquisitionSource, period, employees,
    earliest: minKey === null ? null : periodAt(minKey), latest: latest === null ? null : periodAt(latest),
    totals: selected !== null && insideHistory(selected) ? monthResult(selected) : null,
    trend,
  };
}
