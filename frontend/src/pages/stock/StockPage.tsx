import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Grid, Stack, Typography } from "@mui/material";
import { ArrowLeftRight, Boxes, Download, Hourglass, PackageX, TrendingDown, Upload, Warehouse } from "lucide-react";
import ReactECharts from "../../components/charts/ReportChart";
import { useEchartsTheme } from "../../components/charts/echartsTheme";
import ChartCard from "../../components/charts/ChartCard";
import KpiCard from "../../components/common/KpiCard";
import SimpleBarChart from "../../components/charts/SimpleBarChart";
import GenericDonut from "../../components/charts/GenericDonut";
import InsightModuleHeader from "../../components/insights/InsightModuleHeader";
import InsightDataTable, { StatusChip } from "../../components/insights/InsightDataTable";
import { useAuthStore } from "../../app/store/authStore";
import { formatCompactRial, formatInt, formatPercent } from "../../lib/format";
import { stockApi, type StockOverview } from "../../lib/api/stockApi";

const STATUS_COLORS = ["#9AA5A5", "#E0645A", "#E58A62", "#48B978", "#5B9BD5", "#D4A24C", "#B5734A", "#7A4E8C"];
const days = (d: number | null) => (d === null ? "—" : `${formatInt(Math.round(d))} روز`);

export default function StockPage() {
  const [data, setData] = useState<StockOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canWrite = useAuthStore((s) => s.user?.permissions.includes("data:write") ?? false);
  const { baseTextStyle, tooltipCommon, axisCommon } = useEchartsTheme();

  const load = () => { setLoading(true); stockApi.overview().then(setData).catch((e) => setMessage({ ok: false, text: e?.response?.data?.error ?? "خطا در خواندن موجودی" })).finally(() => setLoading(false)); };
  useEffect(load, []);

  const downloadTemplate = async () => {
    const blob = await stockApi.template();
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "قالب موجودی انبار.xlsx"; a.click(); URL.revokeObjectURL(a.href);
  };
  const upload = async (file?: File) => {
    if (!file) return;
    try { const r = await stockApi.upload(file); setMessage({ ok: true, text: `فایل موجودی ثبت شد: ${formatInt(r.rows)} ردیف در ${formatInt(r.warehouses)} انبار` }); load(); }
    catch (e: any) { setMessage({ ok: false, text: e?.response?.data?.error ?? "بارگذاری ناموفق بود" }); }
    if (fileRef.current) fileRef.current.value = "";
  };

  const heatmapOption = useMemo(() => {
    const h = data?.heatmap; if (!h) return {};
    const max = Math.max(1, ...h.cells.map((c) => c[2]));
    return {
      textStyle: baseTextStyle,
      tooltip: { ...tooltipCommon, formatter: (p: any) => `${h.warehouses[p.value[1]]}<br/>${h.groups[p.value[0]]}: <b>${formatCompactRial(p.value[2])}</b>` },
      grid: { top: 10, right: 10, bottom: 70, left: 10, containLabel: true },
      xAxis: { type: "category", data: h.groups, axisLabel: { ...axisCommon?.axisLabel, rotate: 35, interval: 0 }, splitArea: { show: true } },
      yAxis: { type: "category", data: h.warehouses, axisLabel: { ...axisCommon?.axisLabel, width: 150, overflow: "truncate" }, splitArea: { show: true } },
      visualMap: { min: 0, max, calculable: true, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, inRange: { color: ["#EEF6F3", "#7CC4A4", "#006060", "#033838"] }, formatter: (v: number) => formatCompactRial(v), textStyle: baseTextStyle },
      series: [{ type: "heatmap", data: h.cells, label: { show: false }, emphasis: { itemStyle: { borderColor: "#333", borderWidth: 1 } } }],
    };
  }, [data, baseTextStyle, tooltipCommon, axisCommon]);

  const sankeyOption = useMemo(() => {
    const t = (data?.transfers ?? []).slice(0, 30); if (!t.length) return {};
    const links = new Map<string, number>();
    t.forEach((r) => { const k = `از: ${r.from}|به: ${r.to}`; links.set(k, (links.get(k) ?? 0) + r.value); });
    const nodes = new Set<string>(); [...links.keys()].forEach((k) => k.split("|").forEach((n) => nodes.add(n)));
    return {
      textStyle: baseTextStyle,
      tooltip: { ...tooltipCommon, formatter: (p: any) => p.dataType === "edge" ? `${p.data.source} ← ${p.data.target}<br/><b>${formatCompactRial(p.data.value)}</b>` : p.name },
      series: [{ type: "sankey", left: 10, right: 170, top: 10, bottom: 10, nodeGap: 12, emphasis: { focus: "adjacency" }, lineStyle: { color: "gradient", opacity: 0.45 },
        data: [...nodes].map((name) => ({ name, itemStyle: { color: name.startsWith("از") ? "#D4A24C" : "#006060" } })),
        links: [...links.entries()].map(([k, value]) => { const [source, target] = k.split("|"); return { source, target, value }; }), label: { ...baseTextStyle, fontSize: 11 } }],
    };
  }, [data, baseTextStyle, tooltipCommon]);

  const paretoOption = useMemo(() => {
    const p = data?.abc?.pareto ?? []; if (!p.length) return {};
    const color: Record<string, string> = { A: "#006060", B: "#D4A24C", C: "#9AA5A5" };
    return {
      textStyle: baseTextStyle, tooltip: { ...tooltipCommon, trigger: "axis" },
      grid: { top: 40, right: 50, bottom: 10, left: 10, containLabel: true },
      xAxis: { type: "category", data: p.map((r) => r.name), axisLabel: { show: false } },
      yAxis: [{ type: "value", axisLabel: { ...axisCommon?.axisLabel, formatter: (v: number) => formatCompactRial(v) } }, { type: "value", max: 100, position: "right", axisLabel: { ...axisCommon?.axisLabel, formatter: (v: number) => `${v}٪` } }],
      series: [
        { name: "فروش ۹۰ روز", type: "bar", data: p.map((r) => ({ value: r.amount, itemStyle: { color: color[r.cls] } })), tooltip: { valueFormatter: (v: number) => formatCompactRial(v) } },
        { name: "سهم تجمعی", type: "line", yAxisIndex: 1, smooth: true, symbol: "none", data: p.map((r) => r.cumulativePct), lineStyle: { color: "#E0645A", width: 2 }, markLine: { silent: true, symbol: "none", data: [{ yAxis: 80 }], lineStyle: { type: "dashed", color: "#E0645A" }, label: { formatter: "۸۰٪" } }, tooltip: { valueFormatter: (v: number) => `${v}٪` } },
      ],
    };
  }, [data, baseTextStyle, tooltipCommon, axisCommon]);

  const abcCompare = useMemo(() => {
    const c = data?.abc?.classes ?? []; if (!c.length) return {};
    return {
      textStyle: baseTextStyle, tooltip: { ...tooltipCommon, trigger: "axis", valueFormatter: (v: number) => `${v}٪` },
      legend: { top: 0, textStyle: baseTextStyle }, grid: { top: 40, right: 10, bottom: 10, left: 10, containLabel: true },
      xAxis: { type: "category", data: c.map((r) => `${r.cls} (${formatInt(r.productCount)} کالا)`), axisLabel: { ...axisCommon?.axisLabel, interval: 0 } },
      yAxis: { type: "value", max: 100, axisLabel: { ...axisCommon?.axisLabel, formatter: (v: number) => `${v}٪` } },
      series: [
        { name: "سهم از فروش", type: "bar", data: c.map((r) => r.salesShare), itemStyle: { color: "#006060" }, label: { show: true, position: "top", formatter: (p: any) => `${p.value}٪` } },
        { name: "سهم از ارزش موجودی", type: "bar", data: c.map((r) => r.stockShare), itemStyle: { color: "#D4A24C" }, label: { show: true, position: "top", formatter: (p: any) => `${p.value}٪` } },
      ],
    };
  }, [data, baseTextStyle, tooltipCommon, axisCommon]);

  const s = data?.summary;
  const basis = data?.valueBasis === "cost" ? "به بهای تمام‌شده" : "به میانگین قیمت فروش";
  const actions = (
    <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: "wrap", gap: 1 }}>
      <Button size="small" variant="outlined" startIcon={<Download size={16} />} onClick={downloadTemplate}>دانلود قالب اکسل</Button>
      {canWrite && <Button size="small" variant="contained" startIcon={<Upload size={16} />} onClick={() => fileRef.current?.click()}>بارگذاری فایل موجودی</Button>}
      <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => upload(e.target.files?.[0])} />
    </Stack>
  );

  return (
    <Box>
      <InsightModuleHeader title="موجودی و انبارها" description="روزهای پوشش، نقشه انبارها، رسوب، جابه‌جایی پیشنهادی و تحلیل ABC" source="موجودی انبار.xlsx + فروش" coverage={data?.salesFrom ? { minDate: data.salesFrom, maxDate: data.salesUntil ?? "" } : undefined} />
      {actions}
      {message && <Alert severity={message.ok ? "success" : "error"} sx={{ mb: 2 }} onClose={() => setMessage(null)}>{message.text}</Alert>}
      {data && !data.available && !loading && (
        <Alert severity="info" sx={{ mb: 2 }}>{data.message ?? "هنوز فایل موجودی بارگذاری نشده است."} قالب اکسل را دانلود کنید، خروجی موجودی راهکاران (انبار، کد کالا، موجودی و در صورت امکان بهای واحد) را در آن بریزید و بارگذاری کنید.</Alert>
      )}
      {data?.sample && <Alert severity="warning" sx={{ mb: 2 }}>این داده نمونه و ساختگی است؛ برای تصمیم واقعی، فایل موجودی راهکاران را بارگذاری کنید.</Alert>}
      {(data?.warnings ?? []).map((w) => <Alert key={w} severity="warning" sx={{ mb: 1 }}>{w}</Alert>)}
      {data?.available && (<>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
          ارزش‌ها {basis} محاسبه شده‌اند. میانگین فروش روزانه از {formatInt(data.windowDays)} روز آخر داده فروش ({data.salesFrom} تا {data.salesUntil}) است.
          {data.unpricedProducts ? ` ${formatInt(data.unpricedProducts)} کالا قیمت قابل‌محاسبه نداشتند و ارزششان صفر لحاظ شده است.` : ""}
        </Typography>
        <Grid container spacing={1.5} sx={{ mb: 2 }}>
          {([
            ["ارزش کل موجودی", formatCompactRial(s?.totalValue), Boxes, `${formatInt(s?.warehouses)} انبار · ${formatInt(s?.products)} کالا`],
            ["رسوب (≥۹۰ روز بی‌فروش)", formatCompactRial(s?.deadValue), PackageX, `${formatInt(s?.deadCount)} کالا`],
            ["رو به اتمام (≤۷ روز)", formatInt(s?.runningOutCount), Hourglass, "کالای در حال فروش"],
            ["مازاد (بیش از ۶۰ روز)", formatCompactRial(s?.overstockValue), TrendingDown, "سرمایه خوابیده"],
            ["جابه‌جایی پیشنهادی", formatInt(s?.transferCount), ArrowLeftRight, formatCompactRial(s?.transferValue)],
            ["تعداد کل اقلام", formatInt(s?.totalQty), Warehouse, "واحد شمارش"],
          ] as const).map(([title, value, icon, sub]) => (
            <Grid key={title} size={{ xs: 12, sm: 6, md: 4, lg: 2 }}><KpiCard title={title} value={value} icon={icon} subtitle={sub} loading={loading} /></Grid>
          ))}
        </Grid>

        <Typography variant="h6" sx={{ mb: 1 }}>۱. روزهای پوشش موجودی</Typography>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="وضعیت پوشش بر اساس ارزش موجودی" height={380} loading={loading}>
            <GenericDonut labels={data.coverage?.statusSummary.map((r) => `${r.status} (${formatInt(r.count)})`) ?? []} values={data.coverage?.statusSummary.map((r) => r.value) ?? []} colors={STATUS_COLORS} />
          </ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="کالاهای رو به اتمام (روزهای باقی‌مانده)" height={380} loading={loading} empty={!data.coverage?.runningOut.length} emptyMessage="کالای رو به اتمامی نیست">
            <SimpleBarChart labels={(data.coverage?.runningOut ?? []).slice(0, 15).reverse().map((r) => r.name)} values={(data.coverage?.runningOut ?? []).slice(0, 15).reverse().map((r) => Math.round((r.days ?? 0) * 10) / 10)} valueFormatter={(v) => `${v} روز`} color="#E0645A" />
          </ChartCard></Grid>
        </Grid>
        <ChartCard title="جدول پوشش: کالاهای با موجودی بیش از نیاز" height={360} loading={loading}>
          <InsightDataTable rows={data.coverage?.overstocked ?? []} maxHeight={300} columns={[
            { key: "name", label: "کالا" }, { key: "group", label: "گروه" },
            { key: "qty", label: "موجودی", render: (r) => formatInt(r.qty) },
            { key: "dailySales", label: "فروش روزانه", render: (r) => r.dailySales.toLocaleString("fa-IR", { maximumFractionDigits: 2 }) },
            { key: "days", label: "روز پوشش", render: (r) => days(r.days) },
            { key: "status", label: "وضعیت", render: (r) => <StatusChip label={r.status} /> },
            { key: "value", label: "ارزش", render: (r) => formatCompactRial(r.value) },
          ]} />
        </ChartCard>

        <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>۲. نقشه حرارتی انبار × گروه کالا</Typography>
        <ChartCard title="ارزش موجودی هر گروه در هر انبار" height={Math.max(360, (data.heatmap?.warehouses.length ?? 0) * 38 + 140)} loading={loading}>
          <ReactECharts option={heatmapOption} style={{ height: "100%", width: "100%" }} notMerge />
        </ChartCard>

        <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>۳. رسوب: کالاهای ۹۰ روز یا بیشتر بدون فروش</Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="بیشترین ارزش ریالی رسوب" height={420} loading={loading} empty={!data.dead?.length} emptyMessage="کالای رسوبی پیدا نشد">
            <SimpleBarChart labels={(data.dead ?? []).slice(0, 15).reverse().map((r) => r.name)} values={(data.dead ?? []).slice(0, 15).reverse().map((r) => r.value)} valueFormatter={formatCompactRial} color="#B5734A" />
          </ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 6 }}><ChartCard title="فهرست رسوب" height={420} loading={loading}>
            <InsightDataTable rows={data.dead ?? []} maxHeight={360} columns={[
              { key: "name", label: "کالا" },
              { key: "qty", label: "موجودی", render: (r) => formatInt(r.qty) },
              { key: "value", label: "ارزش", render: (r) => formatCompactRial(r.value) },
              { key: "daysSinceLastSale", label: "آخرین فروش", render: (r) => r.daysSinceLastSale === null ? "هرگز" : `${formatInt(r.daysSinceLastSale)} روز پیش` },
              { key: "warehouses", label: "انبارها", render: (r) => r.warehouses.join("، ") },
            ]} />
          </ChartCard></Grid>
        </Grid>

        <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>۴. پیشنهاد جابه‌جایی بین انبارها</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>هدف: رساندن پوشش انبار کم‌موجودی به ۳۰ روز از انبار دارای مازاد (بیش از ۶۰ روز) یا انبار مرکزی.</Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="جریان ارزش جابه‌جایی" height={460} loading={loading} empty={!data.transfers?.length} emptyMessage="جابه‌جایی لازم نیست">
            <ReactECharts option={sankeyOption} style={{ height: "100%", width: "100%" }} notMerge />
          </ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="فهرست جابه‌جایی" height={460} loading={loading}>
            <InsightDataTable rows={data.transfers ?? []} maxHeight={400} columns={[
              { key: "name", label: "کالا" }, { key: "from", label: "از" }, { key: "to", label: "به" },
              { key: "qty", label: "تعداد", render: (r) => formatInt(r.qty) },
              { key: "value", label: "ارزش", render: (r) => formatCompactRial(r.value) },
              { key: "reason", label: "دلیل" },
            ]} />
          </ChartCard></Grid>
        </Grid>

        <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>۵. تحلیل ABC</Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, lg: 7 }}><ChartCard title="پارتو فروش (۴۰ کالای اول)" height={400} loading={loading}>
            <ReactECharts option={paretoOption} style={{ height: "100%", width: "100%" }} notMerge />
          </ChartCard></Grid>
          <Grid size={{ xs: 12, lg: 5 }}><ChartCard title="سهم فروش در برابر سهم موجودی" height={400} loading={loading}>
            <ReactECharts option={abcCompare} style={{ height: "100%", width: "100%" }} notMerge />
          </ChartCard></Grid>
        </Grid>
        <Box sx={{ mt: 2 }}><InsightDataTable rows={data.abc?.classes ?? []} columns={[
          { key: "cls", label: "دسته" }, { key: "productCount", label: "تعداد کالا", render: (r) => formatInt(r.productCount) },
          { key: "salesShare", label: "سهم فروش", render: (r) => formatPercent(r.salesShare) },
          { key: "stockValue", label: "ارزش موجودی", render: (r) => formatCompactRial(r.stockValue) },
          { key: "stockShare", label: "سهم موجودی", render: (r) => formatPercent(r.stockShare) },
        ]} /></Box>
      </>)}
    </Box>
  );
}
