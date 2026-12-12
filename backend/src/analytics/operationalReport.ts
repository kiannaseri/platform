import type Database from "better-sqlite3";
import type { AppRole } from "../security/authorization";
import { canReadPnl, isPnlIntent } from "../security/analyticsAccess";
import { tryBuildSemanticCalculation } from "./semanticMeasureAgent";
import { tryBuildPlatformAnalysis } from "./platformQuestionAgent";
import { tryBuildForecastAnalysis } from "./forecastQuestionAgent";
import { executeStoredQueryPlan } from "./aiDataQueryPlanner";
import { calculationTimeScope } from "./calculationScope";
import { isOverallPnlQuestion } from "./pnlSummaryMetrics";
import { tryBuildSalesPerformanceReport } from "./salesPerformanceReport";
export { isOverallPnlQuestion } from "./pnlSummaryMetrics";

/** One executable report seam for chat tools, jobs and recipe replay. */
export function executeOperationalReport(question: string, db: Database.Database, role: AppRole) {
  if (!canReadPnl(role) && isPnlIntent(question)) return null;
  if (isOverallPnlQuestion(question)) {
    const scope = calculationTimeScope(question, db, "pnl_summary");
    const metric = /حاشیه/.test(question) ? "pnl.net_margin" : /هزینه/.test(question) ? (/عملیاتی/.test(question) ? "pnl.total_expenses" : "pnl.total_cost") : /حقوق|پاداش/.test(question) ? "pnl.payroll" : /بهای تمام/.test(question) ? "pnl.cogs" : /ناخالص/.test(question) ? "pnl.gross_profit" : /فروش خالص/.test(question) ? "pnl.net_sales" : "pnl.net_profit";
    const result = executeStoredQueryPlan({ kind: "query", dataset: "pnlSummary", metric, dimension: null, title: "صورت سود و زیان کلی", filters: [], year: scope.params.year ?? null, month: scope.params.scopeMonth0 ?? null, relativePeriod: scope.clauses.length ? null : "latest", limit: 1 }, db, role);
    if (result?.presentation.executionRecipe) result.presentation.executionRecipe.question = question;
    return result;
  }
  return tryBuildSalesPerformanceReport(question, db)
    ?? tryBuildForecastAnalysis(question, db) ?? tryBuildPlatformAnalysis(question, db, role) ?? tryBuildSemanticCalculation(question, db);
}
