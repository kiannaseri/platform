import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme, chartPalette } from "../charts/echartsTheme";

export interface InsightSeries {
  name: string;
  data: (number | null)[];
  type?: "line" | "bar";
  color?: string;
  area?: boolean;
  yAxisIndex?: number;
}

interface Props {
  labels: string[];
  series: InsightSeries[];
  valueFormatter?: (value: number) => string;
  secondaryFormatter?: (value: number) => string;
}

export default function InsightMultiSeriesChart({ labels, series, valueFormatter = String, secondaryFormatter }: Props) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 44, right: secondaryFormatter ? 58 : 24, bottom: 34, left: 64, containLabel: true },
    legend: { top: 0, textStyle: { color: baseTextStyle.color, fontFamily: "Yekan Bakh FaNum", fontSize: 12 } },
    tooltip: { trigger: "axis", ...tooltipCommon, valueFormatter },
    xAxis: { type: "category", data: labels, ...axisCommon },
    yAxis: [
      { type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: valueFormatter } },
      ...(secondaryFormatter ? [{ type: "value", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: secondaryFormatter } }] : []),
    ],
    series: series.map((item, index) => ({
      name: item.name,
      type: item.type ?? "line",
      data: item.data,
      yAxisIndex: item.yAxisIndex ?? 0,
      tooltip: { valueFormatter: item.yAxisIndex === 1 && secondaryFormatter ? secondaryFormatter : valueFormatter },
      smooth: item.type !== "bar",
      symbol: "circle",
      symbolSize: 6,
      lineStyle: { width: 3, color: item.color ?? chartPalette[index % chartPalette.length] },
      itemStyle: { color: item.color ?? chartPalette[index % chartPalette.length], borderRadius: item.type === "bar" ? [5, 5, 0, 0] : 0 },
      areaStyle: item.area ? { opacity: 0.12 } : undefined,
      barMaxWidth: 24,
    })),
  };
  return <ReactECharts option={option} style={{ height: "100%", width: "100%" }} notMerge />;
}
