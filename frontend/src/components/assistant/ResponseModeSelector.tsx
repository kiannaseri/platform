import { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { Bot, BrainCircuit, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import type { AssistantResponseMode } from "../../lib/api/assistantApi";
import { brand, surface } from "../../app/theme/palette";

const RESPONSE_MODES: Array<{
  value: AssistantResponseMode;
  label: string;
  shortLabel: string;
  description: string;
  icon: ReactNode;
}> = [
  {
    value: "llm",
    label: "مدل زبانی",
    shortLabel: "مدل",
    description: "پاسخ مستقیم مدل زبانی؛ ایجنت تخصصی وارد محاسبه و پاسخ نمی‌شود.",
    icon: <Sparkles size={16} />,
  },
  {
    value: "agents",
    label: "ایجنت‌ها",
    shortLabel: "ایجنت",
    description: "فقط موتورهای قطعی و آفلاین؛ هیچ درخواستی به مدل زبانی ارسال نمی‌شود.",
    icon: <Bot size={16} />,
  },
  {
    value: "hybrid",
    label: "ترکیبی",
    shortLabel: "ترکیبی",
    description: "مدل سؤال را می‌فهمد و ایجنت‌ها محاسبه، کنترل و شواهد را آماده می‌کنند.",
    icon: <BrainCircuit size={16} />,
  },
];

const responseModeDescription = (mode: AssistantResponseMode): string =>
  RESPONSE_MODES.find((item) => item.value === mode)?.description ?? RESPONSE_MODES[2].description;

interface ResponseModeSelectorProps {
  mode: AssistantResponseMode;
  onChange: (mode: AssistantResponseMode) => void;
  compact?: boolean;
  disabled?: boolean;
}

export default function ResponseModeSelector({ mode, onChange, compact = false, disabled = false }: ResponseModeSelectorProps) {
  return (
    <Box sx={{ display: "grid", gap: compact ? 0.55 : 0.9 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="caption" fontWeight={850} color="text.secondary">
          پاسخ‌دهنده
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={mode}
          disabled={disabled}
          onChange={(_, value: AssistantResponseMode | null) => { if (value) onChange(value); }}
          aria-label="انتخاب موتور پاسخ‌دهنده"
          sx={{
            direction: "rtl",
            bgcolor: surface.glass,
            borderRadius: "10px",
            "& .MuiToggleButton-root": {
              minHeight: compact ? 31 : 36,
              gap: 0.65,
              px: compact ? 1 : 1.35,
              color: "text.secondary",
              borderColor: surface.border,
              fontSize: compact ? "0.72rem" : "0.78rem",
              fontWeight: 750,
              whiteSpace: "nowrap",
              "&.Mui-selected": {
                color: brand.primaryLight,
                bgcolor: "rgba(0, 150, 145, 0.15)",
                borderColor: brand.primary,
              },
            },
          }}
        >
          {RESPONSE_MODES.map((item) => (
            <Tooltip key={item.value} title={item.description} arrow>
              <ToggleButton value={item.value} aria-label={item.label}>
                {item.icon}
                {compact ? item.shortLabel : item.label}
              </ToggleButton>
            </Tooltip>
          ))}
        </ToggleButtonGroup>
      </Box>
      {!compact && (
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.75 }}>
          {responseModeDescription(mode)}
        </Typography>
      )}
    </Box>
  );
}
