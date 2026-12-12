import { useEffect, useState } from "react";
import { Box, CircularProgress, IconButton, Menu, MenuItem, Tooltip, Typography } from "@mui/material";
import { ChevronDown, Plus, RotateCcw } from "lucide-react";
import { formatCompactRial, formatInt } from "../../lib/format";
import { salesApi, type DecompositionPathItem, type DecompositionResult, type TshopSalesDimension, type TshopSalesFilters, type TshopSalesMetric } from "../../lib/api/salesApi";
import { surface } from "../../app/theme/palette";

const DIMENSIONS: { value: TshopSalesDimension; label: string }[] = [
  { value: "center", label: "مرکز فروش" },
  { value: "group", label: "گروه کالا" },
  { value: "product", label: "نام محصول" },
  { value: "employee", label: "کارمند فروش" },
];

interface MenuContext {
  columnIndex: number;
  path: DecompositionPathItem[];
  node?: { dimension: TshopSalesDimension; value: string };
}

export default function SalesDecompositionTree({ filters, metric, total }: { filters: TshopSalesFilters; metric: TshopSalesMetric; total: number }) {
  const [columns, setColumns] = useState<DecompositionResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [menuContext, setMenuContext] = useState<MenuContext | null>(null);
  const formatter = metric === "rial" ? formatCompactRial : formatInt;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    salesApi.tshopDecomposition(filters, metric, "product", [])
      .then((result) => { if (active) setColumns([result]); })
      .catch(() => { if (active) setError("ساخت درخت تحلیلی فروش با خطا مواجه شد."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, metric]);

  const openRootMenu = (element: HTMLElement) => {
    setMenuContext({ columnIndex: -1, path: [] });
    setAnchor(element);
  };

  const openNodeMenu = (element: HTMLElement, columnIndex: number, nodeName: string) => {
    const column = columns[columnIndex];
    setMenuContext({
      columnIndex,
      path: column.path,
      node: { dimension: column.dimension, value: nodeName },
    });
    setAnchor(element);
  };

  const selectDimension = async (dimension: TshopSalesDimension) => {
    const context = menuContext;
    setAnchor(null);
    setMenuContext(null);
    if (!context) return;
    const nextPath = context.node ? [...context.path, context.node] : [];
    setLoading(true);
    setError(null);
    try {
      const result = await salesApi.tshopDecomposition(filters, metric, dimension, nextPath);
      setColumns(context.columnIndex < 0 ? [result] : [...columns.slice(0, context.columnIndex + 1), result]);
    } catch {
      setError("این شکست تحلیلی برای مسیر انتخاب‌شده قابل محاسبه نیست.");
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setColumns([]);
    setLoading(true);
    salesApi.tshopDecomposition(filters, metric, "product", [])
      .then((result) => setColumns([result]))
      .catch(() => setError("ساخت درخت تحلیلی فروش با خطا مواجه شد."))
      .finally(() => setLoading(false));
  };

  return (
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1, direction: "rtl" }}>
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
          {columns.map((column, index) => (
            <Box key={`${column.dimension}-${index}`} sx={{ px: 1, py: 0.35, borderRadius: 0.75, bgcolor: surface.glassHover, border: `1px solid ${surface.border}`, fontSize: 12 }}>
              {DIMENSIONS.find((item) => item.value === column.dimension)?.label}
            </Box>
          ))}
        </Box>
        <Tooltip title="بازنشانی مسیر تحلیل"><IconButton size="small" onClick={reset}><RotateCcw size={15} /></IconButton></Tooltip>
      </Box>

      {error && <Typography variant="body2" color="error" sx={{ mb: 1 }}>{error}</Typography>}
      <Box style={{ direction: "ltr" }} sx={{ flexGrow: 1, minHeight: 0, overflow: "auto", px: 2, pb: 1 }}>
        <Box style={{ direction: "rtl", display: "flex", flexDirection: "row-reverse" }} sx={{ minWidth: 720, minHeight: "100%", alignItems: "center", gap: 4 }}>
          <Box sx={{ width: 178, flexShrink: 0, position: "relative", "&::after": { content: '""', position: "absolute", top: "50%", right: -32, width: 32, borderTop: "2px solid rgba(88,166,176,.45)" } }}>
            <TreeCard
              label={metric === "rial" ? "فروش ریالی" : "فروش تعدادی"}
              value={formatter(total)}
              share={100}
              selected
              onAdd={(element) => openRootMenu(element)}
            />
          </Box>

          {columns.map((column, columnIndex) => {
            const nextPathItem = columns[columnIndex + 1]?.path.find((item) => item.dimension === column.dimension);
            const maxValue = Math.max(...column.nodes.map((node) => metric === "rial" ? node.amount : node.qty), 1);
            return (
              <Box key={`${column.dimension}-${columnIndex}`} sx={{ width: 248, flexShrink: 0, position: "relative", display: "flex", flexDirection: "column", gap: 0.65, "&::before": { content: '""', position: "absolute", left: -32, top: 24, bottom: column.nodes.length > 1 ? 24 : "50%", borderLeft: "2px solid rgba(88,166,176,.34)" } }}>
                {column.nodes.map((node) => {
                  const selected = nextPathItem?.value === node.name;
                  const value = metric === "rial" ? node.amount : node.qty;
                  return (
                    <Box key={node.name} sx={{ position: "relative", "&::before": { content: '""', position: "absolute", left: -32, top: "50%", width: 32, borderTop: "2px solid rgba(88,166,176,.34)" } }}>
                      <TreeCard
                        label={node.name}
                        value={formatter(value)}
                        share={(value / maxValue) * 100}
                        selected={selected}
                        onAdd={columnIndex < 3 ? (element) => openNodeMenu(element, columnIndex, node.name) : undefined}
                      />
                    </Box>
                  );
                })}
                {column.remainingCount > 0 && (
                  <Typography variant="caption" color="text.secondary" sx={{ direction: "rtl", textAlign: "center", mt: 0.5 }}>
                    ۱۰ مورد برتر از {column.nodes.length + column.remainingCount} مورد <ChevronDown size={12} style={{ verticalAlign: "middle" }} />
                  </Typography>
                )}
              </Box>
            );
          })}
          {loading && <CircularProgress size={24} sx={{ ml: 1 }} />}
        </Box>
      </Box>

      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {DIMENSIONS.filter((item) => menuContext?.columnIndex === -1 || !columns
          .slice(0, (menuContext?.columnIndex ?? 0) + 1)
          .some((column) => column.dimension === item.value)).map((item) => (
          <MenuItem key={item.value} onClick={() => selectDimension(item.value)}>{item.label}</MenuItem>
        ))}
      </Menu>
    </Box>
  );
}

function TreeCard({ label, value, share, selected, onAdd }: { label: string; value: string; share: number; selected?: boolean; onAdd?: (element: HTMLElement) => void }) {
  return (
    <Box sx={{ position: "relative", direction: "rtl", minHeight: 48, p: 0.9, pr: 1.1, pl: onAdd ? 4 : 1, borderRadius: 0.8, bgcolor: selected ? "rgba(75,201,192,.12)" : surface.glassStrong, border: `1px solid ${selected ? "rgba(75,201,192,.52)" : surface.border}`, overflow: "hidden" }}>
      <Box sx={{ position: "absolute", insetInlineStart: 0, bottom: 0, height: 4, width: `${Math.max(3, Math.min(100, share))}%`, bgcolor: selected ? "#4BC9C0" : "#006060" }} />
      <Typography variant="body2" fontWeight={800} noWrap title={label}>{label}</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ direction: "ltr", display: "block", textAlign: "right" }}>{value}</Typography>
      {onAdd && (
        <IconButton
          size="small"
          aria-label={`شکستن ${label} بر اساس بعد دیگر`}
          onClick={(event) => onAdd(event.currentTarget)}
          sx={{ position: "absolute", left: 5, top: "50%", transform: "translateY(-50%)", width: 25, height: 25, border: `1px solid ${surface.border}` }}
        >
          <Plus size={14} />
        </IconButton>
      )}
    </Box>
  );
}
