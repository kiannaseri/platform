import ReactECharts from "./ReportChart";
import { Box, Typography } from "@mui/material";
import { useEchartsTheme } from "./echartsTheme";
import { formatInt, formatPercent } from "../../lib/format";

interface Props {
  active: number;
  inactive: number;
}

const CENTER: [string, string] = ["50%", "44%"];

export default function CustomerStatusDonut({ active, inactive }: Props) {
  const { baseTextStyle, tooltipCommon, pageBg } = useEchartsTheme();
  const data = [
    { value: active, name: "فعال", itemStyle: { color: "#4ADE80" } },
    { value: inactive, name: "غیرفعال", itemStyle: { color: "#EA2228" } },
  ];
  const total = active + inactive;
  const activePct = total > 0 ? (active / total) * 100 : 0;

  const option = {
    textStyle: baseTextStyle,
    tooltip: {
      trigger: "item",
      ...tooltipCommon,
      formatter: (p: any) => `${p.name}: ${formatInt(p.value)} (${formatPercent(Number(p.percent))})`,
    },
    legend: {
      bottom: 4,
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 18,
      textStyle: { color: baseTextStyle.color, fontFamily: "Yekan Bakh FaNum", fontSize: 12.5 },
    },
    series: [
      {
        type: "pie",
        radius: ["55%", "76%"],
        center: CENTER,
        avoidLabelOverlap: true,
        itemStyle: { borderColor: pageBg, borderWidth: 2 },
        label: {
          show: true,
          formatter: (p: any) => formatPercent(Number(p.percent)),
          color: baseTextStyle.color,
          fontFamily: "Yekan Bakh FaNum",
          fontSize: 12,
        },
        data,
      },
    ],
  };

  return (
    <Box sx={{ position: "relative", height: "100%", width: "100%", minHeight: 0, containerType: "size" }}>
      <ReactECharts option={option} style={{ height: "100%", width: "100%" }} notMerge />
      <Box
        aria-label={`مشتریان فعال: ${formatPercent(activePct)}`}
        sx={{ position: "absolute", insetInline: 0, top: CENTER[1], transform: "translateY(-50%)", width: "40cqmin", mx: "auto", textAlign: "center", pointerEvents: "none" }}
      >
        <Typography component="div" dir="ltr" data-chart-share sx={{ color: "#4ADE80", fontSize: "clamp(13px, 7cqmin, 21px)", fontWeight: 800, lineHeight: 1.25, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
          {formatPercent(activePct)}
        </Typography>
        <Typography component="div" sx={{ color: "text.secondary", fontSize: 12, lineHeight: 1.4, mt: 0.5 }}>
          مشتری فعال
        </Typography>
      </Box>
    </Box>
  );
}
