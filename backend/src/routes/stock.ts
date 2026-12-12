import express, { Router } from "express";
import { requirePermission, type AuthedRequest } from "../middleware/requireAuth";
import { writeAudit } from "../db/auditDb";
import { canReadPnl } from "../security/analyticsAccess";
import { analyzeStock } from "../stock/stockAnalysis";
import { loadSalesContext, loadStock, saveStockWorkbook, SALES_WINDOW_DAYS, STOCK_FILE_NAME, stockTemplate } from "../stock/stockSource";

/**
 * موجودی و انبارها: روزهای پوشش، نقشه حرارتی انبار×گروه، رسوب، جابه‌جایی بین انبارها و ABC.
 * ارزش به بهای تمام‌شده فقط برای نقش دارای دسترسی سود و زیان؛ بقیه به میانگین قیمت فروش.
 */
export const stockRouter = Router();

stockRouter.get("/overview", async (req: AuthedRequest, res) => {
  try {
    const stock = await loadStock();
    const sales = loadSalesContext();
    if (!stock) {
      return res.json({ available: false, fileName: STOCK_FILE_NAME, salesUntil: sales.salesUntil });
    }
    const analysis = analyzeStock({
      stock: stock.rows, products: sales.products, centerSales: sales.centerSales, centers: sales.centers,
      windowDays: SALES_WINDOW_DAYS, valueBasis: canReadPnl(req.user!.role) ? "cost" : "sale",
    });
    res.json({
      available: true, fileName: STOCK_FILE_NAME, sheet: stock.sheet, sample: stock.sample, warnings: stock.warnings,
      stockUpdatedAt: stock.updatedAt, salesFrom: sales.salesFrom, salesUntil: sales.salesUntil, windowDays: SALES_WINDOW_DAYS,
      ...analysis,
    });
  } catch (error) {
    res.status(422).json({ error: error instanceof Error ? error.message : "تحلیل موجودی انجام نشد." });
  }
});

stockRouter.get("/template", async (_req, res) => {
  const buffer = await stockTemplate();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent("قالب موجودی انبار.xlsx")}`);
  res.send(buffer);
});

const workbookBody = express.raw({ type: "application/octet-stream", limit: "26mb" });
stockRouter.post("/source", requirePermission("data:write"), workbookBody, async (req: AuthedRequest, res) => {
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "فایل Excel ارسال نشد." });
    const parsed = await saveStockWorkbook(req.body);
    writeAudit({
      actor: req.user!.username, action: "stock.source.upload", entityType: "data-source", entityId: "stock",
      details: { rows: parsed.rows.length, sheet: parsed.sheet, sizeBytes: req.body.length }, ipAddress: req.ip,
    });
    res.json({ ok: true, rows: parsed.rows.length, warehouses: new Set(parsed.rows.map((r) => r.warehouse)).size, warnings: parsed.warnings });
  } catch (error) {
    res.status(422).json({ error: error instanceof Error ? error.message : "فایل موجودی ذخیره نشد." });
  }
});
