import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme } from "../charts/echartsTheme";
import { formatCompactRial, formatInt } from "../../lib/format";
import type { TshopSalesDashboard, TshopSalesMetric } from "../../lib/api/salesApi";

const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const COLORS: Record<number, string> = { 1403: "#D4A24C", 1404: "#5A9BD5", 1405: "#4BC9C0" };

export default function SalesMultiYearTrendChart({ rows, metric }: { rows: TshopSalesDashboard["trend"]; metric: TshopSalesMetric }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const formatter = metric === "rial" ? formatCompactRial : formatInt;
  const years = [...new Set(rows.map((row) => row.year))].sort();
  const option = {
    textStyle: baseTextStyle,
    color: years.map((year) => COLORS[year] ?? "#006060"),
    grid: { top: 42, right: 22, bottom: 40, left: 28, containLabel: true },
    legend: { top: 0, data: years.map(String), textStyle: { ...baseTextStyle, fontSize: 12 } },
    tooltip: { trigger: "axis", ...tooltipCommon, valueFormatter: formatter },
    xAxis: { type: "category", data: MONTHS, boundaryGap: false, ...axisCommon, axisLabel: { ...axisCommon.axisLabel, interval: 0, fontSize: 11 } },
    yAxis: { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter } },
    series: years.map((year) => {
      const byMonth = new Map(rows.filter((row) => row.year === year).map((row) => [row.month, metric === "rial" ? row.amount : row.qty]));
      return {
        name: String(year), type: "line", smooth: 0.18, connectNulls: false, symbol: "circle", symbolSize: 7,
        data: Array.from({ length: 12 }, (_, index) => byMonth.get(index + 1) ?? null),
        lineStyle: { width: year === Math.max(...years) ? 3 : 2 },
        itemStyle: { borderWidth: 2 },
        label: {
          show: true,
          position: "top",
          color: baseTextStyle.color,
          fontFamily: "Yekan Bakh FaNum",
          fontSize: 11.5,
          formatter: (params: { value: number | null }) => params.value == null ? "" : formatter(params.value),
        },
        emphasis: { focus: "series" },
      };
    }),
  };
  return <ReactECharts option={option} style={{ width: "100%", height: "100%" }} notMerge />;
}
