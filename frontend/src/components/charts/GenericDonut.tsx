import { Box, Typography } from "@mui/material";
import { useState } from "react";
import ReactECharts from "./ReportChart";
import { useEchartsTheme, chartPalette } from "./echartsTheme";
import { formatCompactRial, formatPercent } from "../../lib/format";

interface Props {
  labels: string[];
  values: number[];
  colors?: string[];
  valueFormatter?: (v: number) => string;
  focusLabel?: string;
}

export default function GenericDonut({ labels, values, colors, valueFormatter = formatCompactRial, focusLabel }: Props) {
  const { baseTextStyle, tooltipCommon, pageBg } = useEchartsTheme();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const palette = colors?.length ? colors : chartPalette;
  const data = labels.flatMap((name, i) => Number.isFinite(values[i]) && values[i] >= 0
    ? [{ name, value: values[i], itemStyle: { color: palette[i % palette.length] } }]
    : []).sort((a, b) => b.value - a.value);
  const visible = data.filter((entry) => selected[entry.name] !== false);
  const total = visible.reduce((sum, entry) => sum + entry.value, 0);
  const focus = focusLabel ? visible.find((entry) => entry.name === focusLabel) : visible[0];
  const center: [string, string] = ["50%", "44%"];
  const option = {
    textStyle: baseTextStyle,
    tooltip: {
      ...tooltipCommon,
      trigger: "item",
      renderMode: "richText",
      valueFormatter,
      formatter: (point: { name: string; value: number; percent: number }) =>
        [point.name, valueFormatter(point.value), formatPercent(point.percent)].join("  |  "),
    },
    legend: {
      type: "scroll",
      bottom: 1,
      left: 8,
      right: 8,
      itemWidth: 9,
      itemHeight: 9,
      textStyle: { ...baseTextStyle, fontSize: 11 },
      selected,
      formatter: (name: string) => name.length > 23 ? name.slice(0, 22) + "…" : name,
    },
    series: [{
      type: "pie",
      center,
      radius: ["55%", "78%"],
      stillShowZeroSum: false,
      showEmptyCircle: true,
      percentPrecision: 2,
      minShowLabelAngle: 15,
      label: {
        show: data.length <= 6,
        color: baseTextStyle.color,
        formatter: (point: { percent: number }) => formatPercent(point.percent),
      },
      itemStyle: { borderWidth: 2, borderColor: pageBg },
      data,
    }],
  };
  return (
    <Box sx={{ position: "relative", height: "100%", minWidth: 0, containerType: "size" }}>
      <ReactECharts
        option={option}
        style={{ height: "100%", width: "100%" }}
        onEvents={{ legendselectchanged: (event: { selected: Record<string, boolean> }) => setSelected(event.selected) }}
        notMerge
      />
      <Box sx={{ position: "absolute", insetInline: 0, top: center[1], transform: "translateY(-50%)", width: "40cqmin", mx: "auto", textAlign: "center", pointerEvents: "none" }}>
        <Typography data-chart-share dir="ltr" fontWeight={800} sx={{ fontSize: "clamp(13px, 7cqmin, 21px)", lineHeight: 1.25, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {formatPercent(focus && total > 0 ? focus.value / total * 100 : null)}
        </Typography>
        {focus && total > 0 && <Typography variant="caption" color="text.secondary" noWrap display="block">{focus.name}</Typography>}
      </Box>
    </Box>
  );
}
