import { Router } from "express";
import { gatherDataHealthReport } from "../analytics/dataHealthSource";
import { canReadPnl } from "../security/analyticsAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

export const dataHealthRouter = Router();

dataHealthRouter.get("/", (req: AuthedRequest, res) => {
  const report = gatherDataHealthReport();
  if (canReadPnl(req.user!.role)) return res.json(report);
  const datasets = report.datasets.filter((item) => item.id !== "pnl" && item.id !== "pnl_detail");
  res.json({
    ...report,
    datasets,
    score: datasets.length ? Math.round(datasets.reduce((sum, item) => sum + item.score, 0) / datasets.length * 10) / 10 : 0,
    totalRows: datasets.reduce((sum, item) => sum + item.rowCount, 0),
    staleDatasetCount: datasets.filter((item) => item.checks.some((check) => check.id === "freshness" && check.affectedRows > 0)).length,
  });
});
