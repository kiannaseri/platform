import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme } from "../charts/echartsTheme";
import { formatCompactRial, formatInt } from "../../lib/format";
import type { TshopSalesDashboard, TshopSalesMetric } from "../../lib/api/salesApi";

export default function SalesDailyAreaChart({ rows, metric }: { rows: TshopSalesDashboard["daily"]; metric: TshopSalesMetric }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const formatter = metric === "rial" ? formatCompactRial : formatInt;
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 18, right: 18, bottom: 32, left: 24, containLabel: true },
    tooltip: { trigger: "axis", ...tooltipCommon, valueFormatter: formatter },
    xAxis: { type: "category", data: rows.map((row) => row.date.slice(-2)), boundaryGap: false, ...axisCommon },
    yAxis: { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter } },
    series: [{
      type: "line", smooth: 0.25, symbol: "circle", symbolSize: 6,
      data: rows.map((row) => metric === "rial" ? row.amount : row.qty),
      lineStyle: { color: "#4BC9C0", width: 3 }, itemStyle: { color: "#4BC9C0" },
      areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(75,201,192,.40)" }, { offset: 1, color: "rgba(0,96,96,.03)" }] } },
      markPoint: { symbolSize: 46, data: [{ type: "max", name: "بیشترین" }], label: { formatter: (params: { value: number }) => formatter(params.value), fontSize: 11.5, fontFamily: "Yekan Bakh FaNum" } },
    }],
  };
  return <ReactECharts option={option} style={{ width: "100%", height: "100%" }} notMerge />;
}
