import { Router } from "express";
import { agentOperationsRepository } from "../ai/agentOperations";
import { AGENT_REGISTRY } from "../ai/agentRegistry";
import { notifyDataChanged } from "../ai/dataChangeEvents";
import { readDataVersion } from "../ai/analysisBootstrap";
import { managementDataAvailable, managementDb } from "../db";
import { requirePermission, type AuthedRequest } from "../middleware/requireAuth";
import { canReadPnl, isPnlIntent } from "../security/analyticsAccess";
import { specializedAgentRunner } from "../ai/specializedAgentRunner";
import { mayUseAgent } from "../ai/userChatScope";

export const agentsRouter = Router();

function isPnlAgent(agentId: string): boolean {
  return AGENT_REGISTRY.find((agent) => agent.id === agentId)?.capabilities.includes("pnl") === true;
}

agentsRouter.get("/", (req: AuthedRequest, res) => {
  const operations = agentOperationsRepository();
  const agents = operations.list().filter((agent) => mayUseAgent(req.user!, agent.id));
  res.json({
    agents,
    summary: {
      total: agents.length,
      enabled: agents.filter((agent) => agent.enabled).length,
      running: agents.filter((agent) => agent.status === "running").length,
      errors: agents.filter((agent) => agent.status === "error").length,
      learned: agents.reduce((sum, agent) => sum + agent.learnedCount, 0),
    },
    commentTasks: operations.listCommentTasks(30).filter((task) => mayUseAgent(req.user!, task.agentId)
      && (canReadPnl(req.user!.role) || (!isPnlAgent(task.agentId) && !isPnlIntent(`${task.targetType} ${task.reply ?? ""}`)))),
  });
});

agentsRouter.get("/:id/history", (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  if (!mayUseAgent(req.user!, id)) return res.status(403).json({ error: "برای این ایجنت دسترسی کافی ندارید." });
  res.json(specializedAgentRunner().history(id).map((job) => ({ ...job, output: canReadPnl(req.user!.role) ? job.output : null })));
});

agentsRouter.patch("/:id", requirePermission("agents:manage"), (req: AuthedRequest, res) => {
  const enabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined;
  const autoRun = typeof req.body?.autoRun === "boolean" ? req.body.autoRun : undefined;
  if (enabled === undefined && autoRun === undefined) return res.status(400).json({ error: "حداقل یکی از enabled یا autoRun لازم است." });
  const updated = agentOperationsRepository().update(String(req.params.id), { enabled, autoRun }, req.user!.username);
  if (!updated) return res.status(404).json({ error: "ایجنت پیدا نشد." });
  return res.json(updated);
});

agentsRouter.post("/:id/run", requirePermission("agents:manage"), async (req: AuthedRequest, res) => {
  const agent = agentOperationsRepository().get(String(req.params.id));
  if (!agent) return res.status(404).json({ error: "ایجنت پیدا نشد." });
  if (!agent.enabled) return res.status(409).json({ error: "ایجنت غیرفعال است." });
  const dataVersion = managementDataAvailable() ? readDataVersion(managementDb()) : null;
  await notifyDataChanged({ source: "manual-refresh", datasets: [`agent-run:${agent.id}`], actor: req.user!.username, dataVersion });
  return res.status(202).json({ ok: true, message: "اجرای ایجنت در صف تحلیل قرار گرفت." });
});
