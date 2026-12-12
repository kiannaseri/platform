import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme } from "../charts/echartsTheme";

export default function MetricHorizontalBarChart({ labels, values, formatter }: { labels: string[]; values: number[]; formatter: (value: number) => string }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const pairs = labels.map((name, index) => ({ name, value: values[index] })).sort((a, b) => a.value - b.value);
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 8, right: 18, bottom: 12, left: 10, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, ...tooltipCommon, valueFormatter: formatter },
    xAxis: { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter } },
    yAxis: { type: "category", data: pairs.map((pair) => pair.name), ...axisCommon, axisLabel: { ...axisCommon.axisLabel, width: 145, overflow: "truncate" } },
    series: [{ type: "bar", data: pairs.map((pair) => pair.value), barMaxWidth: 20, itemStyle: { color: "#006060", borderRadius: [0, 5, 5, 0] } }],
  };
  return <ReactECharts option={option} style={{ width: "100%", height: "100%" }} notMerge />;
}
