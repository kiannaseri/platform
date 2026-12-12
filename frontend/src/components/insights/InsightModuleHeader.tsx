import { Box, Chip, Typography } from "@mui/material";
import { Database, CalendarRange } from "lucide-react";

interface Props {
  title: string;
  description: string;
  source: string;
  coverage?: { minDate?: string; maxDate?: string } | null;
}

export default function InsightModuleHeader({ title, description, source, coverage }: Props) {
  return (
    <Box sx={{ mb: 2.5 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 1.5 }}>
        <Box>
          <Typography variant="h5" fontWeight={900}>{title}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{description}</Typography>
        </Box>
        <Box sx={{
          display: "flex", flexWrap: "wrap", gap: 1, minWidth: 0, maxWidth: "100%",
          "& .MuiChip-root": { minWidth: 0, maxWidth: "100%", height: "auto", minHeight: 24 },
          "& .MuiChip-icon": { flexShrink: 0 },
          "& .MuiChip-label": { whiteSpace: "normal", overflowWrap: "anywhere", py: 0.25 },
        }}>
          <Chip size="small" variant="outlined" icon={<Database size={13} />} label={source} />
          {coverage?.minDate && coverage?.maxDate && (
            <Chip size="small" variant="outlined" icon={<CalendarRange size={13} />} label={`${coverage.minDate} تا ${coverage.maxDate}`} />
          )}
        </Box>
      </Box>
    </Box>
  );
}
