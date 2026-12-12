import { stockRouter } from "./routes/stock";
import express from "express";
import path from "node:path";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { config } from "./config";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { withSystemBudget } from "./ai/tokenBudget";
import { metaRouter } from "./routes/meta";
import { refreshRouter } from "./routes/refresh";
import { requireAuth, requirePermission } from "./middleware/requireAuth";
import { forecastRouter, calculateForecastOverview } from "./routes/forecast";
import { alertsRouter } from "./routes/alerts";
import { commentsRouter } from "./routes/comments";
import { assistantRouter } from "./routes/assistant";
import { dataManagementRouter } from "./routes/dataManagement";
import { auditRouter } from "./routes/audit";
import { securityHeaders } from "./middleware/security";
import { createTunnelOriginGuard } from "./middleware/windowsTunnel";
import { createCorsOptionsDelegate } from "./middleware/corsPolicy";
import { dataHealthRouter } from "./routes/dataHealth";
import { scenarioRouter } from "./routes/scenario";
import { reportsRouter } from "./routes/reports";
import { managementRouter } from "./routes/management";
import { tshopSalesRouter } from "./routes/tshopSales";
import { tshopInsightsRouter } from "./routes/tshop";
import { createAnalysisAgent } from "./ai/analysisAgent";
import { createAutomatedAnalysisEngine } from "./ai/automatedAnalysisEngine";
import { analysisRunRepository } from "./ai/analysisStore";
import { subscribeDataChanges } from "./ai/dataChangeEvents";
import { generateOverview, getProvider } from "./routes/assistant";
import { gatherAnalyticsSnapshot } from "./analytics/snapshot";
import { buildPresentation } from "./analytics/presentation";
import { tryBuildSemanticCalculation } from "./analytics/semanticMeasureAgent";
import { ensureBundledManagementData, managementDataAvailable, managementDb, acquireDbLease } from "./db";
import { readDataVersion, shouldScheduleStartupAnalysis } from "./ai/analysisBootstrap";
import { startExternalContextScheduler } from "./services/externalContextSync";
import { appDataDir } from "./runtimePaths";
import { createMarketWatch } from "./market/router";
import { agentsRouter } from "./routes/agents";
import { agentOperationsRepository } from "./ai/agentOperations";
import { configureCommentAutomation } from "./ai/commentAutomation";
import { workspaceRouter } from "./routes/workspace";
import { analyticsWorkspace } from "./services/analyticsWorkspace";
import { specializedAgentRunner } from "./ai/specializedAgentRunner";
import { resumeInterruptedRefresh } from "./services/tshopDataRefresh";
import { startTshopSyncScheduler } from "./services/tshopSyncScheduler";
import { createStorageBackup } from "./services/storageBackup";
import { managementIntelligence } from "./services/managementIntelligence";
import { respondToGroundedComment } from "./ai/commentEvidence";
import { executeOperationalReport } from "./analytics/operationalReport";

if (config.windowsTunnel) {
  if (!process.env.STORAGE_ROOT || !config.publicDir) throw new Error("WINDOWS_TUNNEL requires STORAGE_ROOT and PUBLIC_DIR");
  const privateDirectories = [config.dataDir, config.appDataDir, config.etlOutputDir, process.env.BACKUP_DIR, config.syncInbox];
  for (const directory of privateDirectories) {
    if (!directory) continue;
    const relative = path.relative(config.publicDir, path.resolve(directory));
    if (!relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))) {
      throw new Error("Private data directories must be outside PUBLIC_DIR");
    }
  }
  if (Buffer.byteLength(config.jwtSecret, "utf8") < 32 || /^(replace|changeme)/i.test(config.jwtSecret)) {
    throw new Error("WINDOWS_TUNNEL requires a strong JWT_SECRET");
  }
}
ensureBundledManagementData();

const automatedAnalysisRepository = analysisRunRepository();
const agentOperations = agentOperationsRepository();
configureCommentAutomation(async (input) => {
  if (!managementDataAvailable()) return "کامنت ثبت شد؛ داده مرجع برای تحلیل موجود نیست.";
  const lease = acquireDbLease();
  try {
    const version = readDataVersion(lease.db);
    const result = analyticsWorkspace().result(input.actor, input.targetId, input.role);
    const reply = await respondToGroundedComment(input, { db: lease.db,
      provider: input.role === "owner" ? getProvider() : null, presentation: result?.presentation });
    return version === readDataVersion(managementDb()) ? reply : "داده هنگام بررسی کامنت تغییر کرد؛ برای تحلیل معتبر، بررسی را با نسخه تازه تکرار کنید.";
  } finally { lease.release(); }
});
const automatedAnalysisAgent = createAnalysisAgent({
  currentDataVersion: () => managementDataAvailable() ? readDataVersion(managementDb()) : null,
  repository: automatedAnalysisRepository,
  engine: createAutomatedAnalysisEngine({
    generateOverview: () => withSystemBudget("reporting-agent", generateOverview),
    gatherSnapshot: gatherAnalyticsSnapshot,
    buildPresentation,
    buildSemanticPresentation: (message) => executeOperationalReport(message, managementDb(), "owner")?.presentation ?? null,
    resolveMode: () => config.ai.enabled ? "hybrid" : "local",
    loadPreviousReports: () => automatedAnalysisRepository.latestCompleted()?.reports ?? [],
  }),
});
subscribeDataChanges(async (event) => {
  const dataVersion = event.dataVersion ?? (managementDataAvailable() ? readDataVersion(managementDb()) : null);
  const requested = event.datasets.filter((dataset) => dataset.startsWith("agent-run:")).map((dataset) => dataset.slice("agent-run:".length)).filter((id) => agentOperations.isEnabled(id));
  if (dataVersion) specializedAgentRunner().enqueue(requested.length ? requested : agentOperations.activeAutoRunIds(), dataVersion, requested.length > 0);
  if (requested.length) return;
  if (dataVersion && managementDataAvailable()) await analyticsWorkspace().refresh(managementDb(), dataVersion);
  if (dataVersion && managementDataAvailable()) await managementIntelligence().refresh(managementDb(), dataVersion);
  if (dataVersion && event.datasets.some((dataset) => dataset === "sales" || dataset === "all")) {
    try { calculateForecastOverview(managementDb(), {}, "owner"); } catch (error) { console.warn("[forecast] automatic archive unavailable", error instanceof Error ? error.message : "insufficient history"); }
  }
  if (dataVersion && process.env.AUTO_BACKUP !== "false") void createStorageBackup(dataVersion).catch((error) => console.error("[backup] snapshot failed", error));
  const latest = automatedAnalysisRepository.latest();
  if (dataVersion && latest?.dataVersion === dataVersion && ["pending", "running", "completed"].includes(latest.status)) return;
  automatedAnalysisAgent.enqueue({
    ...event,
    dataVersion,
  });
});

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.windowsTunnel ? "loopback" : Math.max(0, Math.min(5, Number(process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === "production" ? 1 : 0)) || 0)));

// اکسپرس ۵ به‌طور پیش‌فرض پارسر ساده (بدون پشتیبانی از پرانتز آرایه‌ای مثل years[]=x)
// استفاده می‌کند؛ چون axios فیلترهای آرایه‌ای (center, visitor, years, months, ...)
// را به همین شکل سریالایز می‌کند، باید صریحاً به پارسر extended (qs) برگردیم.
app.set("query parser", "extended");

const allowedOrigins = config.corsOrigin.split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(securityHeaders);
app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
if (config.windowsTunnel) app.use(createTunnelOriginGuard(config.corsOrigin));
app.use(cors(createCorsOptionsDelegate(allowedOrigins)));
// فایل XLSX به‌صورت base64 حدود ۳۳٪ بزرگ‌تر می‌شود؛ سقف parser باید از سقف
// ۲۵ مگابایتی فایل خام بزرگ‌تر باشد، در حالی که خود سرویس اندازه خام را جداگانه می‌سنجد.
app.use(express.json({ limit: "36mb", strict: true }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === "/api/health" || req.path === "/api/data-management/tshop/refresh-status" || req.path.startsWith("/api/assistant/progress/"),
  message: { error: "تعداد درخواست‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید." },
});
const assistantLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method !== "POST",
  message: { error: "تعداد درخواست‌های دستیار هوشمند بیش از حد مجاز است." },
});
app.use(globalLimiter);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", dataReady: managementDataAvailable() });
});

app.use("/api/auth", authRouter);
app.use("/api/users", requireAuth, usersRouter);
app.use("/api/meta", requireAuth, requirePermission("dashboard:read"), metaRouter);
app.use("/api/refresh", requireAuth, requirePermission("pnl:read"), refreshRouter);
app.use("/api/sales/tshop", requireAuth, requirePermission("dashboard:read"), tshopSalesRouter);
app.use("/api/tshop", requireAuth, requirePermission("dashboard:read"), tshopInsightsRouter);
app.use("/api/forecast", requireAuth, requirePermission("dashboard:read"), forecastRouter);
app.use("/api/alerts", requireAuth, requirePermission("dashboard:read"), alertsRouter);
app.use("/api/comments", requireAuth, requirePermission("dashboard:read"), commentsRouter);
app.use("/api/agents", requireAuth, requirePermission("dashboard:read"), agentsRouter);
app.use("/api/assistant", requireAuth, (req, res, next) => {
  const dashboardSurface = ["/overview", "/analysis/latest", "/analysis/history"].includes(req.path.replace(/\/$/, ""));
  return requirePermission(dashboardSurface ? "dashboard:read" : "assistant:use")(req, res, next);
}, assistantLimiter, assistantRouter);
app.use("/api/data-management", requireAuth, dataManagementRouter);
const marketWatch = createMarketWatch(appDataDir);
app.use("/api/market-watch/scheduled", marketWatch.scheduler);
app.use("/api/market-watch", requireAuth, requirePermission("dashboard:read"), marketWatch.router);
app.use("/api/audit", requireAuth, auditRouter);
app.use("/api/data-health", requireAuth, requirePermission("data:read"), dataHealthRouter);
app.use("/api/scenario", requireAuth, requirePermission("pnl:read"), scenarioRouter);
app.use("/api/reports", requireAuth, requirePermission("pnl:read"), reportsRouter);
app.use("/api/management", requireAuth, requirePermission("dashboard:read"), managementRouter);
app.use("/api/stock", requireAuth, requirePermission("dashboard:read"), stockRouter);
app.use("/api/workspace", requireAuth, requirePermission("dashboard:read"), workspaceRouter);

// روی هاست، فایل‌های استاتیک فرانت‌اند build‌شده هم از همین یک پردازش سرو
// می‌شوند (هم‌مبدأ با API، بدون نیاز به CORS). چون BrowserRouter استفاده شده،
// مسیرهای فرانت‌اند (مثل /sales) باید همیشه به index.html برگردند، وگرنه رفرش
// صفحه در آن مسیرها ۴۰۴ می‌دهد.
if (config.publicDir) {
  app.use(express.static(config.publicDir));
  app.get(/^(?!\/api).*/, (_req, res) => {
    // Passing the directory as `root` is reliable across Windows drive letters
    // and Render''s Linux paths, while still preventing traversal outside it.
    res.sendFile("index.html", { root: config.publicDir as string });
  });
}

app.use("/api", (_req, res) => res.status(404).json({ error: "مسیر درخواستی پیدا نشد" }));

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const candidateStatus = typeof error === "object" && error !== null && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  const status = typeof candidateStatus === "number" && candidateStatus >= 400 && candidateStatus < 500
    ? candidateStatus
    : 500;
  if (status === 500) console.error("[http] request failed", error instanceof Error ? error.name : "UnknownError");
  const message = status === 413
    ? "حجم درخواست بیش از حد مجاز است"
    : status === 400
      ? "ساختار درخواست معتبر نیست"
      : "خطای داخلی رخ داد";
  res.status(status).json({ error: message });
});

app.listen(config.port, config.windowsTunnel ? "127.0.0.1" : "0.0.0.0", () => {
  marketWatch.startSchedule();
  console.log(`26-SAP-D-MSR API listening on http://localhost:${config.port}`);
  if (managementDataAvailable()) {
    const version = readDataVersion(managementDb());
    for (const run of automatedAnalysisRepository.interrupted()) if (version && run.dataVersion && run.dataVersion !== version) automatedAnalysisRepository.fail(run.id, "نسخه داده تغییر کرده؛ تحلیل نسخه جدید اجرا می‌شود.", new Date().toISOString());
    if (version) specializedAgentRunner().enqueue(agentOperations.activeAutoRunIds(), version);
  }
  automatedAnalysisAgent.resume();
  if (managementDataAvailable()) {
    const dataVersion = readDataVersion(managementDb());
    if (shouldScheduleStartupAnalysis(dataVersion, automatedAnalysisRepository.latestCompleted())) {
      automatedAnalysisAgent.enqueue({ source: "startup", datasets: ["all"], actor: "system", dataVersion });
    }
  }
  startExternalContextScheduler();
  resumeInterruptedRefresh();
  startTshopSyncScheduler();
  void specializedAgentRunner().drain();
});
