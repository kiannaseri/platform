import { Box, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { responsiveTableLayout } from "../common/responsiveTableLayout";

export interface InsightColumn<Row> {
  key: keyof Row | string;
  label: string;
  render?: (row: Row) => ReactNode;
  align?: "right" | "center" | "left";
}

interface Props<Row extends object> {
  rows: Row[];
  columns: InsightColumn<Row>[];
  emptyMessage?: string;
  maxHeight?: number;
}

export function StatusChip({ label }: { label: string }) {
  const color = label.includes("فعال") && !label.includes("غیر")
    ? "success"
    : label.includes("محقق") || label.includes("بیش")
      ? "success"
      : label.includes("پایان") || label.includes("ریزش") || label.includes("عقب")
        ? "error"
        : "warning";
  return <Chip size="small" color={color} variant="outlined" label={label} />;
}

export default function InsightDataTable<Row extends object>({ rows, columns, emptyMessage = "داده‌ای موجود نیست", maxHeight = 420 }: Props<Row>) {
  if (!rows.length) {
    return <Box sx={{ height: maxHeight, display: "grid", placeItems: "center" }}><Typography color="text.secondary">{emptyMessage}</Typography></Box>;
  }
  return (
    <TableContainer sx={{ maxHeight }}>
      <Table role="table" stickyHeader size="small" sx={responsiveTableLayout}>
        <TableHead>
          <TableRow>
            {columns.map((column) => <TableCell key={String(column.key)} align={column.align ?? "right"} sx={{ fontWeight: 800 }}>{column.label}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody role="rowgroup">
          {rows.map((row, rowIndex) => (
            <TableRow key={rowIndex} role="row" hover>
              {columns.map((column, index) => (
                <TableCell key={String(column.key)} align={column.align ?? "right"} role="cell" data-label={column.label} data-wide={index === 0 || undefined}>
                  {column.render ? column.render(row) : String((row as unknown as Record<string, unknown>)[String(column.key)] ?? "—")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
