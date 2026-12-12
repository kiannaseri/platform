import ReactECharts from "./ReportChart";
import { brand } from "../../app/theme/palette";
import { useEchartsTheme } from "./echartsTheme";

interface Props {
  labels: string[];
  values: number[];
  valueFormatter: (v: number) => string;
  color?: string;
  highlightIndex?: number;
  highlightColor?: string;
}

export default function SimpleBarChart({ labels, values, valueFormatter, color, highlightIndex, highlightColor }: Props) {
  const { baseTextStyle, axisCommon, tooltipCommon } = useEchartsTheme();
  const option = {
    textStyle: baseTextStyle,
    // containLabel:true به‌جای یک left ثابت حدسی — فضای لازم برای برچسب‌های محور Y
    // (که طولشان بسته به داده متغیر است، مثلاً نام مشتری/مرکز) را خودِ ECharts
    // دقیقاً بر اساس محتوای واقعی محاسبه می‌کند، پس نه برچسب بلند بریده/همپوشان
    // می‌شود و نه برای برچسب کوتاه فضای خالی زیادی حروم می‌شود.
    grid: { top: 10, right: 20, bottom: 10, left: 12, containLabel: true },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      ...tooltipCommon,
      valueFormatter: (v: number) => valueFormatter(v),
    },
    xAxis: {
      type: "value",
      ...axisCommon,
      axisLabel: { ...axisCommon.axisLabel, formatter: valueFormatter },
    },
    yAxis: { type: "category", data: labels, ...axisCommon },
    series: [
      {
        type: "bar",
        data: values.map((v, i) => ({
          value: v,
          itemStyle: { color: i === highlightIndex ? (highlightColor ?? "#FBBF24") : (color ?? brand.secondary) },
        })),
        itemStyle: { borderRadius: [0, 6, 6, 0] },
        barMaxWidth: 18,
      },
    ],
  };

  return <ReactECharts option={option} style={{ height: "100%", width: "100%" }} notMerge />;
}
