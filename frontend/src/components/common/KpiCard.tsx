import { Paper, Typography, Box, Skeleton } from "@mui/material";
import type { ComponentType } from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import Sparkline from "./Sparkline";
import { brand, semantic, surface } from "../../app/theme/palette";
import { formatPercent } from "../../lib/format";
import { useState } from "react";
import KpiSourceDialog from "./KpiSourceDialog";
import { useGlobalFilters } from "../../app/store/filtersStore";
import type { TraceRequest } from "../../lib/api/workspaceApi";
import { usePageTraceStore } from "../../app/store/pageTraceStore";

interface Props {
  title: string;
  value: string;
  icon?: ComponentType<{ size?: number }>;
  trendPct?: number | null;
  subtitle?: string;
  loading?: boolean;
  sparkline?: number[];
  provenance?: TraceRequest;
}

export default function KpiCard({ title, value, icon: Icon, trendPct, subtitle, loading, sparkline, provenance }: Props) {
  const [trace, setTrace] = useState<TraceRequest | null>(null);
  const filters = useGlobalFilters();
  const local = usePageTraceStore();
  const openSource = () => { if (!loading) setTrace(provenance ?? { title, path: window.location.pathname, filters: { years: filters.years.map(Number), months: filters.months.map(Number), dateFrom: filters.dateFrom, dateTo: filters.dateTo, fields: local.path === window.location.pathname ? local.fields : {} } }); };
  const trendPositive = typeof trendPct === "number" && trendPct >= 0;
  const valueLength = value.replace(/\s/g, "").length;
  const valueFontSize = valueLength > 25
    ? { xs: 12.5, md: 13.5 }
    : valueLength > 19
      ? { xs: 14, md: 15 }
      : { xs: 17, md: 19 };
  return (
    <><Paper
      elevation={0}
      role="button"
      tabIndex={loading ? -1 : 0}
      aria-label={`نمایش منبع ${title}`}
      onClick={openSource}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openSource(); } }}
      sx={{
        position: "relative",
        cursor: loading ? "default" : "pointer",
        "&:focus-visible": { outline: `2px solid ${brand.primaryLight}`, outlineOffset: 3 },
        p: 1.75,
        borderRadius: 1.25,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        gap: 0.5,
        minHeight: 92,
        overflow: "hidden",
        transition: "transform .22s cubic-bezier(.2,.8,.3,1.1), box-shadow .22s ease, border-color .22s ease",
        "&:hover": {
          transform: "translateY(-1px)",
          borderColor: surface.borderStrong,
          boxShadow: "0 16px 36px rgba(0,0,0,0.36), 0 0 0 1px rgba(75,201,192,0.08)",
        },
        "&:hover .kpi-accent": { opacity: 1 },
      }}
    >
      <Box
        className="kpi-accent"
        sx={{
          position: "absolute",
          insetInlineStart: 0,
          top: 0,
          bottom: 0,
          width: 3,
          opacity: 0.5,
          transition: "opacity .22s ease",
          backgroundColor: brand.primaryLight,
          boxShadow: "0 0 16px rgba(75,201,192,0.28)",
        }}
      />
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontSize: 12.5, lineHeight: 1.45 }}>
          {title}
        </Typography>
        {Icon && (
          <Box
            sx={{
              width: 24,
              height: 24,
              borderRadius: "8px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              bgcolor: "rgba(75,201,192,0.14)",
              color: "primary.light",
              flexShrink: 0,
              transition: "transform .25s cubic-bezier(.34,1.56,.64,1), background-color .2s ease",
              ".MuiPaper-root:hover &": {
                transform: "scale(1.12) rotate(-4deg)",
                bgcolor: "rgba(75,201,192,0.22)",
              },
            }}
          >
            <Icon size={13} />
          </Box>
        )}
      </Box>

      <Box sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 1, flexGrow: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          {loading ? (
            <Skeleton variant="text" width={70} height={28} sx={{ bgcolor: surface.glassHover }} />
          ) : (
            <Typography
              variant="subtitle1"
              fontWeight={800}
              title={value}
              sx={{
                direction: "ltr",
                textAlign: "right",
                fontSize: valueFontSize,
                lineHeight: 1.35,
                letterSpacing: "-0.018em",
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              }}
            >
              {value}
            </Typography>
          )}
          {(subtitle || typeof trendPct === "number") && !loading && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 0.25 }}>
              {typeof trendPct === "number" && (
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.3,
                    color: trendPositive ? semantic.positive : semantic.danger,
                  }}
                >
                  {trendPositive ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                  <Typography variant="caption" fontWeight={700} sx={{ fontSize: 11.5 }}>
                    {formatPercent(Math.abs(trendPct))}
                  </Typography>
                </Box>
              )}
              {subtitle && (
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11.5 }}>
                  {subtitle}
                </Typography>
              )}
            </Box>
          )}
        </Box>
        {!loading && sparkline && sparkline.length > 1 && (
          <Box sx={{ flexShrink: 0, opacity: 0.9 }}>
            <Sparkline data={sparkline} color="auto" width={72} height={30} />
          </Box>
        )}
      </Box>
    </Paper><KpiSourceDialog request={trace} onClose={() => setTrace(null)} /></>
  );
}
