import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { requirePermission } from "../middleware/requireAuth";
import { marketMonitor } from "./monitor";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function createMarketWatch(directory: string) {
  const monitor = marketMonitor(directory);
  const router = Router();
  router.get("/", (_req, res) => res.json(monitor.get().status()));
  router.get("/:id/history", (req, res) => {
    const history = monitor.get().history(req.params.id);
    return history ? res.json(history) : res.sendStatus(404);
  });
  router.get("/:id/audience", (req, res) => {
    const history = monitor.get().audienceHistory(req.params.id);
    return history ? res.json(history) : res.sendStatus(404);
  });
  router.post("/run", requirePermission("data:write"), (_req, res) =>
    res.status(202).json({ started: monitor.get().start(true) }));

  const scheduler = Router();
  scheduler.post("/", (req, res) => {
    const secret = process.env.MARKET_WATCH_SCHEDULE_TOKEN;
    if (!secret) return res.sendStatus(404);
    const supplied = req.headers.authorization;
    if (typeof supplied !== "string" || !timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`))) return res.sendStatus(401);
    return res.status(202).json({ started: monitor.get().start() });
  });
  return { router, scheduler, startSchedule: monitor.startSchedule };
}
