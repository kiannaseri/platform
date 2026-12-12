import ReactECharts from "./ReportChart";
import { brand } from "../../app/theme/palette";
import { useEchartsTheme } from "./echartsTheme";
import { formatCompactRial } from "../../lib/format";

interface Props {
  labels: string[];
  values: number[];
  color?: string;
}

export default function HorizontalBarChart({ labels, values, color = brand.secondary }: Props) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const pairs = labels.map((l, i) => ({ l, v: values[i] })).sort((a, b) => a.v - b.v);

  const option = {
    textStyle: baseTextStyle,
    // containLabel:true — رجوع کنید به همین توضیح در SimpleBarChart.tsx: فضای محور Y
    // به‌جای حدس ثابت، خودکار بر اساس طول واقعی برچسب (که می‌تواند خیلی متفاوت باشد،
    // مثلاً نام مشتری در برابر نام دسته‌ی هزینه) محاسبه می‌شود.
    grid: { top: 10, right: 20, bottom: 10, left: 12, containLabel: true },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      ...tooltipCommon,
      valueFormatter: (v: number) => formatCompactRial(v),
    },
    xAxis: {
      type: "value",
      ...axisCommon,
      axisLabel: { ...axisCommon.axisLabel, formatter: (v: number) => formatCompactRial(v) },
    },
    yAxis: { type: "category", data: pairs.map((p) => p.l), ...axisCommon },
    series: [
      {
        type: "bar",
        data: pairs.map((p) => p.v),
        itemStyle: { borderRadius: [0, 6, 6, 0], color },
        barMaxWidth: 18,
      },
    ],
  };

  return <ReactECharts option={option} style={{ height: "100%", width: "100%" }} notMerge />;
}
