import { Router } from "express";
import type { AuthedRequest } from "../middleware/requireAuth";
import { managementDb } from "../db";
import { readDataVersion } from "../ai/analysisBootstrap";
import { analyticsWorkspace } from "../services/analyticsWorkspace";
import { buildLiveMeetingBrief, buildManagementAdvice, managementIntelligence, meetingBrief, synthesizeManagementAdvice } from "../services/managementIntelligence";
import { governanceRepository } from "../governance/governanceRepository";
import { writeAudit } from "../db/auditDb";
import { createAiProvider } from "../ai/providerFactory";
import { config } from "../config";

export const managementIntelligenceRouter = Router();
function provider() { try { return createAiProvider(config.ai, { enforceBudget: true }); } catch { return null; } }
function currentResult(req: AuthedRequest) {
  const item = analyticsWorkspace().result(req.user!.username, String(req.body?.resultId ?? ""), req.user!.role);
  if (!item || item.dataVersion !== readDataVersion(managementDb())) throw new Error("نتیجه معتبر و هم‌نسخه پیدا نشد؛ محاسبه را با داده تازه تکرار کنید.");
  return item;
}
managementIntelligenceRouter.get("/briefing", async (req: AuthedRequest, res) => {
  try {
    const version = readDataVersion(managementDb()) ?? "";
    if (!version) return res.status(422).json({ error: "ابتدا داده معتبر را بارگذاری کنید." });
    const repo = managementIntelligence();
    await repo.refresh(managementDb(), version);
    const freshVersion = readDataVersion(managementDb()) ?? version;
    let brief = buildLiveMeetingBrief(managementDb(), req.user!.role, freshVersion, governanceRepository().freshExternalContext(), repo.decisions(req.user!.username, req.user!.role));
    const advice = await synthesizeManagementAdvice(brief.advice, "خلاصه مدیریتی جلسه؛ اولویت‌ها، فرضیه‌ها و اقدام‌ها", provider(), req.user!.role);
    if (freshVersion !== readDataVersion(managementDb())) return res.status(409).json({ error: "داده هنگام تهیه گزارش تغییر کرد؛ دوباره گزارش بگیرید." });
    brief = meetingBrief(brief.presentations, req.user!.role, freshVersion, brief.advice.externalContext, brief.decisions, advice);
    brief.presentations.forEach((p) => analyticsWorkspace().record(req.user!.username, p.title, p, freshVersion));
    res.json(brief);
  } catch { res.status(422).json({ error: "گزارش جلسه از داده فعال ساخته نشد؛ منابع داده را بررسی کنید." }); }
});
managementIntelligenceRouter.post("/advice", async (req: AuthedRequest, res) => {
  try {
    const item = currentResult(req);
    const advice = await synthesizeManagementAdvice(buildManagementAdvice([item.presentation], req.user!.role, item.dataVersion, governanceRepository().freshExternalContext()), item.question, provider(), req.user!.role);
    if (item.dataVersion !== readDataVersion(managementDb())) return res.status(409).json({ error: "داده تغییر کرد؛ محاسبه را دوباره اجرا کنید." });
    res.json(advice);
  }
  catch (error) { res.status(422).json({ error: (error as Error).message }); }
});
managementIntelligenceRouter.get("/memory", (req: AuthedRequest, res) => res.json(managementIntelligence().memories(req.user!.username, req.user!.role)));
managementIntelligenceRouter.get("/memory/:id/history", (req: AuthedRequest, res) => {
  res.json(managementIntelligence().memoryHistory(String(req.params.id), req.user!.username, req.user!.role));
});
managementIntelligenceRouter.patch("/memory/:id", (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.status(403).json({ error: "اصلاح حافظه فقط برای Owner مجاز است." });
  try {
    const item = managementIntelligence().reviseMemory(String(req.params.id), req.body ?? {}, req.user!.username, req.user!.role);
    if (!item) return res.status(404).json({ error: "حافظه پیدا نشد." });
    writeAudit({ actor: req.user!.username, action: "management.memory.revised", entityType: "management-memory", entityId: item.id });
    res.json(item);
  } catch (error) { res.status(422).json({ error: (error as Error).message }); }
});
managementIntelligenceRouter.post("/memory", (req: AuthedRequest, res) => {
  try {
    const input = req.body ?? {};
    const recipe = input.kind === "method" ? currentResult(req).presentation.executionRecipe : undefined;
    const item = managementIntelligence().proposeMemory(req.user!.username, req.user!.role, { kind: input.kind, title: input.title, content: input.content, audience: input.audience, recipe });
    writeAudit({ actor: req.user!.username, action: "management.memory.proposed", entityType: "management-memory", entityId: item.id });
    res.status(201).json(item);
  } catch (error) { res.status(422).json({ error: (error as Error).message }); }
});
managementIntelligenceRouter.post("/memory/:id/review", (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.status(403).json({ error: "تأیید یا لغو حافظه فقط برای Owner مجاز است." });
  try {
    const item = managementIntelligence().reviewMemory(String(req.params.id), req.body?.status, req.user!.username, req.user!.role);
    if (!item) return res.status(404).json({ error: "حافظه پیدا نشد." });
    writeAudit({ actor: req.user!.username, action: `management.memory.${item.status}`, entityType: "management-memory", entityId: item.id });
    res.json(item);
  } catch (error) { res.status(422).json({ error: (error as Error).message }); }
});
managementIntelligenceRouter.post("/memory/:id/replay", async (req: AuthedRequest, res) => {
  try {
    const presentation = await managementIntelligence().replayMethod(String(req.params.id), req.user!.role, managementDb());
    if (!presentation) return res.status(422).json({ error: "روش تأییدشده و قابل اجرای مجاز پیدا نشد." });
    const version = readDataVersion(managementDb()) ?? "";
    res.json(analyticsWorkspace().record(req.user!.username, presentation.title, presentation, version));
  } catch { res.status(422).json({ error: "روش با داده فعال قابل محاسبه نیست؛ عدد قبلی استفاده نشد." }); }
});
managementIntelligenceRouter.get("/decisions", async (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.json([]);
  const version = readDataVersion(managementDb());
  if (version) await managementIntelligence().refresh(managementDb(), version);
  res.json(managementIntelligence().decisions(req.user!.username, req.user!.role));
});
managementIntelligenceRouter.post("/decisions", (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.status(403).json({ error: "ثبت تصمیم تأییدشده فقط برای Owner مجاز است." });
  try {
    const item = currentResult(req);
    const decision = managementIntelligence().createDecision(req.user!.username, req.user!.role, { ...req.body, presentation: item.presentation, dataVersion: item.dataVersion });
    writeAudit({ actor: req.user!.username, action: "management.decision.confirmed", entityType: "management-decision", entityId: decision.id });
    res.status(201).json(decision);
  } catch (error) { res.status(422).json({ error: (error as Error).message }); }
});
managementIntelligenceRouter.get("/decisions/:id/observations", (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.status(403).json({ error: "دسترسی کافی ندارید." });
  res.json(managementIntelligence().observations(String(req.params.id), req.user!.username, req.user!.role));
});
