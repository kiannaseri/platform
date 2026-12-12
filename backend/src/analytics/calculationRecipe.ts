import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { AnalyticsPresentation } from "./presentation";
import type { AppRole } from "../security/authorization";
import { executeStoredQueryPlan } from "./aiDataQueryPlanner";
import { executeStoredFormulaPlan } from "./aiFormulaPlanner";
import { executeStoredCompositePlan } from "./aiCompositeAnalysisPlanner";
import { canReadPnl, isPnlIntent, scopePresentation } from "../security/analyticsAccess";
import { executeOperationalReport } from "./operationalReport";
import { parsePageContext, createPageReadView } from "../ai/pageContext";
import { queryLiveDataset } from "./liveDataQuery";

export type CalculationRecipe = NonNullable<AnalyticsPresentation["executionRecipe"]>;

export const CALCULATION_RECIPE_KINDS = ["query", "formula", "composite", "semantic", "report"] as const;

export function combineCalculationResults(parts: readonly AnalyticsPresentation[], question: string): AnalyticsPresentation {
  const first = parts[0];
  const steps = parts.map(part => part.executionRecipe);
  const canReplay = steps.length >= 2 && steps.length <= 8 && steps.every(step => step && step.kind !== "report");
  return {
    ...first,
    id: randomUUID(),
    title: "گزارش چندبخشی",
    summary: parts.map(part => part.summary).join("\n\n"),
    sourceLabel: [...new Set(parts.map(part => part.sourceLabel))].join(" + "),
    queryContext: undefined,
    executionRecipe: canReplay ? { kind: "report", question, plan: { steps } } : undefined,
    appliedContext: { period: "دوره هر بخش در همان بخش آمده است", filters: [], dataVersion: first.appliedContext?.dataVersion },
    widgets: parts.flatMap(part => [{
      type: "insight" as const, title: part.title, tone: "neutral" as const,
      text: [part.appliedContext?.period, ...part.appliedContext?.filters ?? []].filter(Boolean).join("، "),
    }, ...part.widgets]),
    explainability: {
      method: "deterministic-metrics",
      evidence: parts.flatMap(part => part.explainability.evidence),
      caveats: [...new Set(parts.flatMap(part => part.explainability.caveats))],
    },
  };
}

/** Replays a validated calculation, never cached numbers or arbitrary SQL/code. */
export async function executeCalculationRecipe(recipe: CalculationRecipe, db: Database.Database, role: AppRole): Promise<AnalyticsPresentation | null> {
  if (!recipe || !CALCULATION_RECIPE_KINDS.includes(recipe.kind) || typeof recipe.question !== "string") return null;
  if (!canReadPnl(role) && isPnlIntent(JSON.stringify(recipe))) return null;
  if (recipe.scope) {
    const scope = parsePageContext(recipe.scope, role); if (!scope) return null;
    const scopedDb = createPageReadView(db, scope);
    try {
      const result = await executeCalculationRecipe({ ...recipe, scope: undefined }, scopedDb, role);
      return result ? { ...result, executionRecipe: recipe } : null;
    } finally { scopedDb.close(); }
  }
  if (recipe.kind === "report") {
    const steps = recipe.plan?.steps;
    if (!Array.isArray(steps) || steps.length < 2 || steps.length > 8 || steps.some(step => !step || step.kind === "report")) return null;
    const valid: AnalyticsPresentation[] = [];
    for (const step of steps) {
      const result = await executeCalculationRecipe(step, db, role);
      if (!result) return null;
      valid.push(result);
    }
    return { ...combineCalculationResults(valid, recipe.question), executionRecipe: recipe };
  }
  if (recipe.kind === "query" && recipe.plan?.kind === "live-query") {
    try { return queryLiveDataset(db,role,recipe.plan).presentation; } catch { return null; }
  }
  const result = recipe.kind === "query" ? executeStoredQueryPlan(recipe.plan ?? {}, db, role)
    : recipe.kind === "formula" ? executeStoredFormulaPlan(recipe.plan ?? {}, recipe.question, db, role)
      : recipe.kind === "composite" ? executeStoredCompositePlan(recipe.plan ?? {}, db, role)
        : executeOperationalReport(recipe.question, db, role);
  if (!result) return null;
  const scoped = scopePresentation(result.presentation, role);
  // Never turn a mixed sensitive computation into a different, partially filtered KPI.
  if (!scoped || scoped.widgets.length !== result.presentation.widgets.length || scoped.explainability.evidence.length !== result.presentation.explainability.evidence.length) return null;
  return { ...scoped, executionRecipe: recipe };
}
