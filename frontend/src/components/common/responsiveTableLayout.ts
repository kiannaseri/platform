import type { SxProps, Theme } from "@mui/material";

export const responsiveTableLayout: SxProps<Theme> = (theme) => ({
  "& td": { overflowWrap: "anywhere", verticalAlign: "top" },
  [theme.breakpoints.down("md")]: {
    display: "block",
    "& thead": {
      position: "absolute",
      width: "1px",
      height: "1px",
      clipPath: "inset(50%)",
      overflow: "hidden",
      whiteSpace: "nowrap",
    },
    "& tbody": { display: "block" },
    "& tbody tr": {
      display: "grid",
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
      borderBottom: "1px solid",
      borderColor: "divider",
      px: 0.5,
      py: 0.75,
    },
    "& tbody tr:last-of-type": { borderBottom: 0 },
    "& tbody td": { display: "block", minWidth: 0, borderBottom: 0, px: 1, py: 0.75 },
    "& tbody td[data-wide]": { gridColumn: "1 / -1" },
    "& tbody td[data-label]::before": {
      content: "attr(data-label)",
      display: "block",
      color: "text.secondary",
      fontSize: "0.75rem",
      marginBottom: "0.25rem",
    },
  },
});
