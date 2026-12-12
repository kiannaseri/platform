import { Autocomplete, Paper, TextField } from "@mui/material";
import { usePageTraceFilters } from "../../app/store/pageTraceStore";

export interface InsightFilterDefinition {
  label: string;
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
}

export default function InsightFilters({ filters }: { filters: InsightFilterDefinition[] }) {
  const names: Record<string, string> = { "مرکز فروش": "centers", "فروشگاه": "centers", "کارمند فروش": "employees", "صندوق‌دار": "employees", "ویزیتور": "employees", "گروه کالا": "groups", "نوع تارگت": "types", "نوع هدف": "types", "مسئول": "entities", "نام مسئول": "entities", "فرد یا مرکز": "entities" };
  usePageTraceFilters(Object.fromEntries(filters.filter((filter) => names[filter.label]).map((filter) => [names[filter.label], filter.value])));
  if (!filters.length) return null;
  return (
    <Paper elevation={0} sx={{ p: 1.5, mb: 2, display: "flex", flexWrap: "wrap", gap: 1.5 }}>
      {filters.map((filter) => (
        <Autocomplete
          key={filter.label}
          multiple
          size="small"
          options={filter.options}
          value={filter.value}
          onChange={(_, value) => filter.onChange(value)}
          sx={{ minWidth: 0, flex: { xs: "1 1 100%", sm: "1 1 210px" }, maxWidth: { sm: 360 } }}
          renderInput={(params) => <TextField {...params} label={filter.label} placeholder="همه" />}
        />
      ))}
    </Paper>
  );
}
