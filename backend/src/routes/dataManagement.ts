import express, { Router } from "express";
import { DATASET_CATALOG, getDatasetDescriptor } from "../data-import/catalog";
import { uploadedFileToCsv } from "../data-import/fileParser";
import { createImportPreview, getImportJob, listImportJobs, publishImport, rollbackImport } from "../data-import/importManager";
import type { DatasetId } from "../data-import/importCore";
import { requirePermission, type AuthedRequest } from "../middleware/requireAuth";
import { writeAudit } from "../db/auditDb";
import { notifyDataChanged } from "../ai/dataChangeEvents";
import { getTshopRefreshStatus, isTshopRefreshRunning, listTshopSources, missingTshopSources, rollbackTshopData, saveTshopSource, scheduleTshopRefresh } from "../services/tshopDataRefresh";
import { managementDataAvailable } from "../db";
import { canReadPnl } from "../security/analyticsAccess";
import type { AppRole } from "../security/authorization";

export const dataManagementRouter = Router();

const PNL_SOURCE_KEYS = new Set(["pnlDetail", "pnlSummary"]);
function scopeRefreshResult<T extends { counts: Record<string, number> }>(result: T, role: AppRole): T {
  if (canReadPnl(role)) return result;
  return { ...result, counts: Object.fromEntries(Object.entries(result.counts).filter(([key]) => !/(pnl|profit|margin|cost|payroll)/i.test(key))) };
}
function scopedRefreshStatus(role: AppRole) {
  const status = getTshopRefreshStatus();
  if (canReadPnl(role)) return status;
  const { recoveryOptions: _recoveryOptions, ...scoped } = status;
  return {
    ...scoped,
    error: scoped.error ? "بازسازی داده انجام نشد؛ جزئیات در سطح مالک قابل مشاهده است." : null,
    result: scoped.result ? { ...scopeRefreshResult(scoped.result, role), outputPath: "", backupPath: null } : null,
  };
}
dataManagementRouter.get("/tshop/sources", requirePermission("data:read"), (req: AuthedRequest, res) => {
  res.json(listTshopSources().filter((source) => canReadPnl(req.user!.role) || !PNL_SOURCE_KEYS.has(source.key)));
});
dataManagementRouter.get("/tshop/refresh-status", requirePermission("data:read"), (req: AuthedRequest, res) => {
  res.json(scopedRefreshStatus(req.user!.role));
});

const workbookBody = express.raw({ type: "application/octet-stream", limit: "26mb" });

dataManagementRouter.post("/tshop/sources/:key", requirePermission("data:write"), workbookBody, async (req: AuthedRequest, res) => {
  try {
    if (!canReadPnl(req.user!.role) && PNL_SOURCE_KEYS.has(String(req.params.key))) return res.status(403).json({ error: "برای این منبع دسترسی کافی ندارید" });
    if (isTshopRefreshRunning()) return res.status(409).json({ error: "بازسازی قبلی هنوز در حال اجراست؛ پس از پایان دوباره تلاش کنید." });
    // کلاینت جدید فایل را باینری می‌فرستد تا سربار ۳۳٪ base64 و فشار حافظه حذف
    // شود. JSON قدیمی برای سازگاری با نسخه‌ی قبلی فرانت‌اند همچنان پذیرفته است.
    const workbook = Buffer.isBuffer(req.body) ? req.body : req.body?.contentBase64;
    const upload = await saveTshopSource(String(req.params.key), workbook);
    const source = upload.source;
    const actor = req.user!.username;
    const ipAddress = req.ip;
    writeAudit({
      actor,
      action: "tshop.source.upload",
      entityType: "data-source",
      entityId: source.key,
      details: { fileName: source.fileName, sizeBytes: source.sizeBytes },
      ipAddress,
    });
    const haveDatabase = managementDataAvailable();
    const missingSources = haveDatabase ? [] : missingTshopSources();
    const refreshScheduled = (haveDatabase || missingSources.length === 0) && scheduleTshopRefresh({
      source: "manual-import", actor, ...(haveDatabase ? { sourceKey: source.key, uploadGeneration: upload.generation } : {}),
    }, (error) => {
      upload.rollback();
      writeAudit({
        actor,
        action: "tshop.data.rebuild.failed",
        entityType: "data-source",
        entityId: source.key,
        details: { error: error instanceof Error ? error.message : "بازسازی داده انجام نشد." },
        ipAddress,
      });
    });
    res.status(refreshScheduled ? 202 : 201).json({
      source,
      refresh: null,
      refreshScheduled,
      waitingForSources: missingSources.length > 0,
      refreshStatus: scopedRefreshStatus(req.user!.role),
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "فایل قابل ذخیره‌سازی نیست." });
  }
});

dataManagementRouter.post("/tshop/rebuild", requirePermission("data:write"), async (req: AuthedRequest, res) => {
  try {
    if (isTshopRefreshRunning()) return res.status(409).json({ error: "یک بازسازی دیگر در حال اجراست." });
    const missing = missingTshopSources();
    if (missing.length) return res.status(422).json({ error: `فایل‌های زیر هنوز بارگذاری نشده‌اند: ${missing.map((item) => item.fileName).join("، ")}` });
    const scheduled = scheduleTshopRefresh({ source: "manual-import", actor: req.user!.username });
    writeAudit({
      actor: req.user!.username,
      action: "tshop.data.rebuild.scheduled",
      entityType: "database",
      entityId: getTshopRefreshStatus().startedAt ?? undefined,
      details: { scheduled },
      ipAddress: req.ip,
    });
    res.status(202).json({ scheduled, status: scopedRefreshStatus(req.user!.role) });
  } catch (error) {
    res.status(422).json({ error: error instanceof Error ? error.message : "بازسازی داده انجام نشد." });
  }
});

dataManagementRouter.post("/tshop/rollback", requirePermission("data:rollback"), async (req: AuthedRequest, res) => {
  try {
    const result = await rollbackTshopData(req.user!.username);
    writeAudit({ actor: req.user!.username, action: "tshop.data.rollback", entityType: "database", entityId: result.dataVersion, ipAddress: req.ip });
    res.json(scopeRefreshResult(result, req.user!.role));
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "بازگردانی انجام نشد." });
  }
});

dataManagementRouter.get("/datasets", requirePermission("data:read"), (_req, res) => {
  res.json(DATASET_CATALOG.map(({ templateCsv: _template, ...dataset }) => dataset));
});

dataManagementRouter.get("/datasets/:id/template", requirePermission("data:read"), (req, res) => {
  const dataset = getDatasetDescriptor(String(req.params.id));
  if (!dataset) return res.status(404).json({ error: "مجموعه داده پیدا نشد" });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${dataset.id}-template.csv"`);
  res.send(`\uFEFF${dataset.templateCsv}`);
});

dataManagementRouter.get("/imports", requirePermission("data:read"), (req, res) => {
  res.json(listImportJobs(Number(req.query.limit) || 30));
});

dataManagementRouter.get("/imports/:id", requirePermission("data:read"), (req, res) => {
  const job = getImportJob(String(req.params.id));
  if (!job) return res.status(404).json({ error: "درخواست ورود داده پیدا نشد" });
  res.json(job);
});

dataManagementRouter.post("/imports/preview", requirePermission("data:write"), async (req: AuthedRequest, res) => {
  try {
    const dataset = getDatasetDescriptor(String(req.body?.datasetId ?? ""));
    const fileName = typeof req.body?.fileName === "string" ? req.body.fileName : "";
    if (!dataset || !fileName) return res.status(400).json({ error: "نوع داده و نام فایل الزامی است" });
    const csvContent = await uploadedFileToCsv({ fileName, content: req.body?.content, contentBase64: req.body?.contentBase64 });
    const job = createImportPreview({ datasetId: dataset.id as DatasetId, fileName, csvContent, actor: req.user!.displayName });
    writeAudit({ actor: req.user!.username, action: "data.preview", entityType: "import", entityId: job.id, details: { datasetId: job.datasetId, fileName: job.fileName, status: job.status }, ipAddress: req.ip });
    res.status(201).json(job);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "فایل قابل پردازش نیست" });
  }
});

dataManagementRouter.post("/imports/:id/publish", requirePermission("data:write"), async (req: AuthedRequest, res) => {
  try {
    const job = publishImport(String(req.params.id));
    writeAudit({ actor: req.user!.username, action: "data.publish", entityType: "import", entityId: job.id, details: { datasetId: job.datasetId, validRows: job.validRows }, ipAddress: req.ip });
    await notifyDataChanged({ source: "manual-import", datasets: [job.datasetId], actor: req.user!.username });
    res.json(job);
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "انتشار انجام نشد" });
  }
});

dataManagementRouter.post("/imports/:id/rollback", requirePermission("data:rollback"), async (req: AuthedRequest, res) => {
  try {
    const job = rollbackImport(String(req.params.id));
    writeAudit({ actor: req.user!.username, action: "data.rollback", entityType: "import", entityId: job.id, details: { datasetId: job.datasetId }, ipAddress: req.ip });
    await notifyDataChanged({ source: "rollback", datasets: [job.datasetId], actor: req.user!.username });
    res.json(job);
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "بازگردانی انجام نشد" });
  }
});
