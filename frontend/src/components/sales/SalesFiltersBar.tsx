import { Autocomplete, Box, Paper, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { BadgeDollarSign, PackageCheck } from "lucide-react";
import type { TshopSalesDashboard, TshopSalesMetric } from "../../lib/api/salesApi";
import { usePageTraceFilters } from "../../app/store/pageTraceStore";

interface Props {
  options: TshopSalesDashboard["filters"] | null;
  centers: string[];
  employees: string[];
  groups: string[];
  metric: TshopSalesMetric;
  onCentersChange: (value: string[]) => void;
  onEmployeesChange: (value: string[]) => void;
  onGroupsChange: (value: string[]) => void;
  onMetricChange: (value: TshopSalesMetric) => void;
}

export default function SalesFiltersBar({
  options,
  centers,
  employees,
  groups,
  metric,
  onCentersChange,
  onEmployeesChange,
  onGroupsChange,
  onMetricChange,
}: Props) {
  usePageTraceFilters({ centers, employees, groups });
  return (
    <Paper elevation={0} sx={{ p: 2, mb: 2.5, borderRadius: 1, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "minmax(270px,1.2fr) repeat(3,minmax(190px,1fr))" }, alignItems: "center" }}>
      <Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.75 }}>
          مبنای محاسبه تمام نمودارها
        </Typography>
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          value={metric}
          onChange={(_, value: TshopSalesMetric | null) => value && onMetricChange(value)}
          aria-label="انتخاب مبنای فروش"
        >
          <ToggleButton value="quantity" sx={{ gap: 0.75 }}><PackageCheck size={15} /> تعدادی</ToggleButton>
          <ToggleButton value="rial" sx={{ gap: 0.75 }}><BadgeDollarSign size={15} /> ریالی</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Autocomplete multiple size="small" options={options?.centers ?? []} value={centers} onChange={(_, value) => onCentersChange(value)} renderInput={(params) => <TextField {...params} label="مرکز فروش" placeholder={centers.length ? "" : "همه مراکز"} />} />
      <Autocomplete multiple size="small" options={options?.employees ?? []} value={employees} onChange={(_, value) => onEmployeesChange(value)} renderInput={(params) => <TextField {...params} label="کارمند فروش" placeholder={employees.length ? "" : "همه کارکنان"} />} />
      <Autocomplete multiple size="small" options={options?.groups ?? []} value={groups} onChange={(_, value) => onGroupsChange(value)} renderInput={(params) => <TextField {...params} label="گروه کالا" placeholder={groups.length ? "" : "همه گروه‌ها"} />} />
    </Paper>
  );
}
