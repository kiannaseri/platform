import ReactECharts from "../charts/ReportChart";
import { useEchartsTheme, chartPalette } from "../charts/echartsTheme";
import { formatCompactRial, formatPercent } from "../../lib/format";

interface Point {
  name: string;
  sales: number;
  marginPct: number;
  profit: number;
}

export default function InsightScatterChart({ points }: { points: Point[] }) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const maxProfit = Math.max(1, ...points.map((point) => Math.abs(point.profit)));
  const option = {
    textStyle: baseTextStyle,
    grid: { top: 16, right: 24, bottom: 48, left: 72 },
    tooltip: {
      ...tooltipCommon,
      formatter: (p: any) => `${p.data.name}<br/>فروش: ${formatCompactRial(p.data.value[0])}<br/>حاشیه: ${formatPercent(p.data.value[1])}<br/>سود: ${formatCompactRial(p.data.profit)}`,
    },
    xAxis: { type: "value", name: "فروش خالص", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: formatCompactRial } },
    yAxis: { type: "value", name: "حاشیه سود", ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: (v: number) => formatPercent(v) } },
    series: [{
      type: "scatter",
      data: points.map((point, index) => ({
        name: point.name,
        value: [point.sales, point.marginPct],
        profit: point.profit,
        symbolSize: 12 + Math.sqrt(Math.abs(point.profit) / maxProfit) * 34,
        itemStyle: { color: point.profit >= 0 ? chartPalette[index % chartPalette.length] : "#E0645A", opacity: 0.82 },
      })),
      label: { show: points.length <= 10, formatter: (p: any) => p.data.name, position: "top", color: baseTextStyle.color, fontFamily: "Yekan Bakh FaNum", fontSize: 11.5 },
    }],
  };
  return <ReactECharts option={option} style={{ height: "100%", width: "100%" }} notMerge />;
}
