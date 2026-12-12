import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import ECharts from "echarts-for-react";
import { useMediaQuery } from "@mui/material";
import type { EChartsOption, XAxisComponentOption, YAxisComponentOption } from "echarts";

function mapComponents<T>(components: T | T[] | undefined, adapt: (item: T) => T) {
  return Array.isArray(components) ? components.map(adapt) : components && adapt(components);
}

function compactChartOptions(option: EChartsOption): EChartsOption {
  const hasDataZoom = Array.isArray(option.dataZoom)
    ? option.dataZoom.some((zoom) => zoom.type === "slider")
    : option.dataZoom?.type === "slider";
  function adaptAxis<T extends XAxisComponentOption | YAxisComponentOption>(axis: T, vertical: boolean): T {
    const category = axis.type === "category" || (axis.type == null && "data" in axis);
    const width = vertical ? 86 : 64;
    return {
      ...axis,
      ...(!category && { splitNumber: vertical ? 4 : 3 }),
      axisLabel: {
        ...axis.axisLabel,
        fontSize: 11,
        margin: 5,
        hideOverlap: true,
        ...(category && {
          width: Math.min(typeof axis.axisLabel?.width === "number" ? axis.axisLabel.width : width, width),
          overflow: "truncate",
        }),
        ...(!vertical && !category && { showMinLabel: false, showMaxLabel: false }),
      },
    } as T; // The original axis type and its formatter stay paired.
  }
  return {
    ...option,
    grid: mapComponents(option.grid, (grid) => ({
      ...grid,
      left: 8,
      right: 8,
      bottom: hasDataZoom ? grid.bottom : 12,
      containLabel: true,
    })),
    xAxis: mapComponents(option.xAxis, (axis) => adaptAxis(axis, false)),
    yAxis: mapComponents(option.yAxis, (axis) => adaptAxis(axis, true)),
    legend: mapComponents(option.legend, (legend) => legend.orient === "vertical" ? legend : ({
      ...legend,
      type: "scroll",
      left: 4,
      right: 4,
      itemGap: 8,
      itemWidth: 12,
      textStyle: { ...legend.textStyle, fontSize: 11, width: 115, overflow: "truncate" },
    })),
    series: mapComponents(option.series, (series) => {
      if (series.type !== "line" && series.type !== "bar" && series.type !== "scatter" && series.type !== "pie") {
        return series;
      }
      return typeof series.labelLayout === "function"
        ? series
        : { ...series, labelLayout: { ...series.labelLayout, hideOverlap: true } };
    }),
    radar: mapComponents(option.radar, (radar) => ({
      ...radar, radius: "52%", axisNameGap: 7,
      axisName: { ...radar.axisName, fontSize: 11, width: 92, overflow: "break" },
    })),
    tooltip: mapComponents(option.tooltip, (tooltip) => ({
      ...tooltip,
      confine: true,
      extraCssText: `${tooltip.extraCssText ?? ""};max-width:calc(100vw - 64px);white-space:normal;overflow-wrap:anywhere;`,
    })),
  };
}

export default function ReportChart(props: ComponentProps<typeof ECharts>) {
  const chartRef = useRef<ECharts>(null);
  const [compact, setCompact] = useState(false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const option = props.option as EChartsOption;

  useLayoutEffect(() => {
    const element = chartRef.current?.ele;
    if (!element) return;
    const update = (width: number) => {
      if (width > 0) setCompact(width < 460);
    };
    update(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const displayOption = useMemo(() => ({
    ...(compact ? compactChartOptions(option) : option),
    ...(reducedMotion && { animation: false }),
  }), [compact, option, reducedMotion]);

  return (
    <ECharts
      {...props}
      ref={chartRef}
      style={{ width: "100%", minWidth: 0, maxWidth: "100%", ...props.style }}
      option={displayOption}
    />
  );
}
