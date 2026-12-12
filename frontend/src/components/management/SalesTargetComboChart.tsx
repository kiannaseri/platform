import ReactECharts from "../charts/ReportChart";
import type { ComboRow } from "../../lib/api/managementApi";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import { useEchartsTheme } from "../charts/echartsTheme";

export default function SalesTargetComboChart({ rows }: { rows: ComboRow[] }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const data = [...rows].sort((a, b) => b.netAmount - a.netAmount).slice(0, 10);
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 56, right: 118, bottom: 78, left: 62 },
    legend: { top: 0, data: ["فروش ریالی", "فروش تعدادی", "تعداد فاکتور", "تحقق تارگت"], textStyle: { ...baseTextStyle, fontSize: 12 } },
    tooltip: { trigger: "axis", ...tooltipCommon },
    xAxis: { type: "category", data: data.map((row) => row.name), ...axisCommon, axisLabel: { ...axisCommon.axisLabel, rotate: 25, width: 95, overflow: "truncate" } },
    yAxis: [
      { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: formatCompactRial } },
      { type: "value", name: "تعداد", position: "right", ...axisCommon, splitLine: { show: false }, axisLabel: { ...axisCommon.axisLabel, formatter: formatInt } },
      // محور درصد کنار محور تعداد جابه‌جا می‌شود؛ قبلاً هر دو روی هم سمت راست رسم می‌شدند و برچسب‌ها قاطی می‌شد.
      { type: "value", name: "تحقق", position: "right", offset: 58, min: 0, ...axisCommon, splitLine: { show: false }, axisLine: { show: true }, axisLabel: { ...axisCommon.axisLabel, formatter: formatPercent } },
    ],
    series: [
      { name: "فروش ریالی", type: "bar", data: data.map((row) => row.netAmount), itemStyle: { color: "#006060", borderRadius: [4, 4, 0, 0] }, barMaxWidth: 24 },
      { name: "فروش تعدادی", type: "bar", yAxisIndex: 1, data: data.map((row) => row.qty), itemStyle: { color: "#4BC9C0", borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
      { name: "تعداد فاکتور", type: "bar", yAxisIndex: 1, data: data.map((row) => row.invoiceCount), itemStyle: { color: "#D4A24C", borderRadius: [4, 4, 0, 0] }, barMaxWidth: 12 },
      { name: "تحقق تارگت", type: "line", yAxisIndex: 2, data: data.map((row) => row.achievementPct), symbolSize: 7,
        lineStyle: { color: "#58A6B0", width: 3 }, itemStyle: { color: "#58A6B0" }, areaStyle: { color: "rgba(88,166,176,.18)" },
        tooltip: { valueFormatter: formatPercent } },
    ],
  };
  return <ReactECharts option={option} style={{ width: "100%", height: "100%" }} notMerge />;
}
