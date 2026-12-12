import { Router } from "express";
import type { AuthedRequest } from "../middleware/requireAuth";
import {
  getTshopRefreshStatus,
  isTshopRefreshRunning,
  listTshopSources,
  scheduleTshopRefresh,
} from "../services/tshopDataRefresh";

export const refreshRouter = Router();

let lastRunStatus: Record<string, { success: boolean; error?: string; ranAt: string; source: "manual" | "watcher" | "scheduled" }> = {};

refreshRouter.post("/", async (req: AuthedRequest, res) => {
  if (isTshopRefreshRunning()) {
    return res.status(409).json({ error: "یک بروزرسانی دیگر در حال اجراست" });
  }
  const missing = listTshopSources().filter((source) => !source.present);
  if (missing.length) {
    return res.status(422).json({ error: `فایل‌های زیر هنوز بارگذاری نشده‌اند: ${missing.map((source) => source.fileName).join("، ")}` });
  }
  const scheduled = scheduleTshopRefresh(
    { source: "manual-refresh", actor: req.user?.username ?? "authenticated-user" },
    (error) => {
      const message = error instanceof Error ? error.message : "بروزرسانی داده انجام نشد.";
      lastRunStatus = { tshop: { success: false, error: message, ranAt: new Date().toISOString(), source: "manual" } };
    },
  );
  if (!scheduled) {
    return res.status(409).json({ error: "یک بروزرسانی دیگر در حال اجراست" });
  }
  lastRunStatus = {};
  return res.status(202).json({ success: true, scheduled: true, status: getTshopRefreshStatus() });
});

refreshRouter.get("/status", (_req, res) => {
  const refreshStatus = getTshopRefreshStatus();
  const source = refreshStatus.trigger === "scheduled-sync" ? "scheduled" : refreshStatus.trigger === "watcher" ? "watcher" : "manual";
  if (refreshStatus.phase === "completed" && refreshStatus.result) {
    lastRunStatus = {
      tshop: {
        success: true,
        ranAt: refreshStatus.finishedAt ?? refreshStatus.result.builtAt,
        source,
      },
    };
  } else if (refreshStatus.phase === "failed" && refreshStatus.error) {
    lastRunStatus = {
      tshop: {
        success: false,
        error: refreshStatus.error,
        ranAt: refreshStatus.finishedAt ?? new Date().toISOString(),
        source,
      },
    };
  }
  res.json({ inProgress: refreshStatus.inProgress, refreshStatus, lastRunStatus, sources: listTshopSources() });
});
