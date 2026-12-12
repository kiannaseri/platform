import { Router } from "express";
import { auditDb } from "../db/auditDb";
import { requirePermission, type AuthedRequest } from "../middleware/requireAuth";
import { canReadPnl } from "../security/analyticsAccess";

export const auditRouter = Router();

auditRouter.get("/", requirePermission("audit:read"), (req: AuthedRequest, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const rows = auditDb().prepare("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>;
  res.json(canReadPnl(req.user!.role) ? rows : rows.filter((row) => !/(pnl|profit|margin|cost|payroll|سود|زیان|هزینه)/iu.test(JSON.stringify(row))));
});
