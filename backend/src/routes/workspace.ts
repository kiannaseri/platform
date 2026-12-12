import { Router } from "express";
import type { AuthedRequest } from "../middleware/requireAuth";
import { managementDb } from "../db";
import { analyticsWorkspace } from "../services/analyticsWorkspace";
import { kpiProvenance } from "../analytics/kpiProvenance";
import { canReadPnl, isPnlIntent, scopePresentation } from "../security/analyticsAccess";
import { readDataVersion } from "../ai/analysisBootstrap";
import { createStorageBackup, storageStatus } from "../services/storageBackup";
import { analysisRunRepository } from "../ai/analysisStore";
import { managementIntelligenceRouter } from "./managementIntelligence";

export const workspaceRouter = Router();
workspaceRouter.use("/management", managementIntelligenceRouter);
workspaceRouter.get("/storage", (req: AuthedRequest, res) => req.user!.role === "owner" ? res.json(storageStatus()) : res.status(403).json({ error: "دسترسی کافی ندارید." }));
workspaceRouter.post("/backup", async (req: AuthedRequest, res) => {
  if (req.user!.role !== "owner") return res.status(403).json({ error: "دسترسی کافی ندارید." });
  try { res.json(await createStorageBackup(readDataVersion(managementDb()) ?? "")); } catch { res.status(500).json({ error: "نسخه پشتیبان ساخته نشد؛ فضای ذخیره‌سازی را بررسی کنید." }); }
});
workspaceRouter.get("/kpis", async (req: AuthedRequest, res) => {
  const version = readDataVersion(managementDb());
  if (version && analyticsWorkspace().list(req.user!.username, req.user!.role).some((item) => item.dataVersion !== version)) await analyticsWorkspace().refresh(managementDb(), version);
  res.json({ dataVersion: version, items: analyticsWorkspace().list(req.user!.username, req.user!.role) });
});
workspaceRouter.post("/kpis", async (req: AuthedRequest, res) => {
  try {
    const title = String(req.body?.title ?? "");
    if (!canReadPnl(req.user!.role) && isPnlIntent(title)) return res.status(403).json({ error: "برای این شاخص دسترسی کافی ندارید." });
    res.status(201).json(await analyticsWorkspace().save(req.user!.username, String(req.body?.resultId ?? ""), title, req.user!.role, managementDb(), readDataVersion(managementDb()) ?? undefined));
  } catch (error) { res.status(422).json({ error: error instanceof Error ? error.message : "شاخص ذخیره نشد." }); }
});
workspaceRouter.delete("/kpis/:id", (req: AuthedRequest, res) => {
  res.json({ ok: analyticsWorkspace().remove(req.user!.username, String(req.params.id)) });
});
workspaceRouter.post("/provenance", (req: AuthedRequest, res) => {
  try {
    const savedId = typeof req.body?.savedId === "string" ? req.body.savedId : null;
    const saved = savedId ? analyticsWorkspace().list(req.user!.username, req.user!.role).find((item) => item.id === savedId) : null;
    if (savedId && !saved?.presentation) return res.status(422).json({ error: saved?.error ?? "شاخص ذخیره‌شده در حساب شما پیدا نشد." });
    const id = saved?.presentation?.id ?? (typeof req.body?.resultId === "string" ? req.body.resultId : null);
    let item = id ? analyticsWorkspace().result(req.user!.username, id, req.user!.role) : null;
    const currentVersion = readDataVersion(managementDb());
    if (id && !item) {
      const run = analysisRunRepository().latestCompleted();
      const found = run?.reports.find((report) => report.presentation.id === id)?.presentation;
      const scoped = found ? scopePresentation(found, req.user!.role) : null;
      if (scoped) item = { id, presentation: scoped, question: scoped.title, dataVersion: run?.dataVersion ?? "" };
    }
    if (id && !item) return res.status(404).json({ error: "این نتیجه در حساب شما پیدا نشد." });
    if (item && currentVersion && item.dataVersion !== currentVersion) return res.status(409).json({ error: "این پاسخ متعلق به نسخه قبلی داده است. محاسبه را دوباره اجرا کنید تا ردیف‌های منبع با عدد پاسخ همخوان باشند." });
    const title = String(req.body?.title ?? item?.presentation.title ?? "شاخص").slice(0, 160);
    res.json({ dataVersion: readDataVersion(managementDb()), ...kpiProvenance(managementDb(), req.user!.role, { title, path: String(req.body?.path ?? ""), filters: req.body?.filters, offset: Number(req.body?.offset) || 0, presentation: item?.presentation, question: item?.question }) });
  } catch (error) { res.status(422).json({ error: error instanceof Error ? error.message : "جزئیات منبع بارگذاری نشد." }); }
});
workspaceRouter.get("/actions", (req: AuthedRequest, res) => res.json(analyticsWorkspace().actions(req.user!.username, req.user!.role)));
workspaceRouter.post("/actions", (req: AuthedRequest, res) => {
  const title = String(req.body?.title ?? "").trim(); const description = String(req.body?.description ?? "").trim();
  if (!title || !description || title.length > 120 || description.length > 12000) return res.status(400).json({ error: "عنوان و شرح اقدام را وارد کنید." });
  if (!canReadPnl(req.user!.role) && isPnlIntent(`${title} ${description}`)) return res.status(403).json({ error: "برای این اقدام دسترسی کافی ندارید." });
  res.status(201).json(analyticsWorkspace().createAction(req.user!.username, title, description));
});
workspaceRouter.patch("/actions/:id", (req: AuthedRequest, res) => res.json({ ok: analyticsWorkspace().completeAction(req.user!.username, String(req.params.id)) }));
