import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme } from "../charts/echartsTheme";
import { formatCompactRial, formatInt } from "../../lib/format";
import type { MonthlySalesRow } from "../../lib/api/managementApi";

const MONTHS = ["فرو", "ارد", "خرد", "تیر", "مرد", "شهر", "مهر", "آبا", "آذر", "دی", "بهم", "اسف"];

export default function MonthlyYearChart({ rows, year, metric }: { rows: MonthlySalesRow[]; year: number; metric: "qty" | "amount" }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const byMonth = new Map(rows.filter((row) => row.year === year).map((row) => [row.month, metric === "qty" ? row.qty : row.netAmount]));
  const formatter = metric === "qty" ? formatInt : formatCompactRial;
  const values = Array.from({ length: 12 }, (_, index) => byMonth.get(index + 1) ?? null);
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 18, right: 10, bottom: 28, left: 12, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, ...tooltipCommon, valueFormatter: formatter },
    xAxis: { type: "category", data: MONTHS, ...axisCommon, axisLabel: { ...axisCommon.axisLabel, interval: 0, fontSize: 11 } },
    yAxis: { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter } },
    series: [{
      type: "bar", data: values, barMaxWidth: 18,
      itemStyle: { color: year === 1405 ? "#4BC9C0" : year === 1404 ? "#006060" : "#D4A24C", borderRadius: [4, 4, 0, 0] },
      emphasis: { itemStyle: { color: "#74C69D" } },
    }],
  };
  return <ReactECharts option={option} style={{ width: "100%", height: "100%" }} notMerge />;
}
