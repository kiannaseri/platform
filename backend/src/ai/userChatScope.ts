import type Database from "better-sqlite3";
import { classifyAnalysisQuestion } from "../analytics/analysisQuestionRouter";
import type { CalculationRecipe } from "../analytics/calculationRecipe";
import type { AnalyticsPresentation } from "../analytics/presentation";
import { canReadPnl, isPnlIntent } from "../security/analyticsAccess";
import { CHAT_SECTIONS, type AppAccount } from "../security/userAccounts";
import { AGENT_REGISTRY } from "./agentRegistry";

export function mayUseAgent(account: AppAccount, id: string): boolean {
  const agent = AGENT_REGISTRY.find((item) => item.id === id);
  return Boolean(agent && (canReadPnl(account.role) || !agent.capabilities.includes("pnl"))
    && (account.role === "owner" || account.agentIds === null || account.agentIds.includes(id)));
}

export function hasRestrictedChat(account: AppAccount): boolean {
  return account.role !== "owner" && (account.chatSections !== null || account.agentIds !== null);
}

export function permittedChatDatasets(account: AppAccount): string[] {
  const sections = account.chatSections ?? Object.keys(CHAT_SECTIONS) as Array<keyof typeof CHAT_SECTIONS>;
  return [...new Set(sections.flatMap((id) => [...CHAT_SECTIONS[id].datasets]))];
}

const domainDataset: Readonly<Record<string, string>> = {
  sales: "sales_lines", ecommerce: "sales_lines", basket: "sales_lines", horeca: "sales_lines",
  targets: "targets", club: "club_lines", receivables: "receivables",
};

export function questionWithinDatasets(question: string, datasets: readonly string[]): boolean {
  if (isPnlIntent(question)) return false;
  const domains = classifyAnalysisQuestion(question).domains;
  // Generic words such as customer and invoice match sales as well as a more
  // precise subject. With an explicit specialized subject it owns that mention.
  const mentionsSales = /فروش/.test(question.replace(/هدف فروش|فروش آنلاین/g, ""));
  return domains.filter((domain) => domain !== "sales" || domains.length === 1 || mentionsSales)
    .every((domain) => datasets.includes(domainDataset[domain]));
}

export function recipeDataset(recipe: CalculationRecipe | undefined): string | null {
  if (recipe?.kind !== "query" || !recipe.plan || typeof recipe.plan !== "object") return null;
  const plan = recipe.plan as { kind?: string; dataset?: string };
  return plan.kind === "live-query" && typeof plan.dataset === "string" ? plan.dataset : null;
}

export function presentationWithinDatasets(presentation: AnalyticsPresentation, datasets: readonly string[]): boolean {
  const evidence = presentation.explainability.evidence;
  return evidence.length > 0 && evidence.every((item) => {
    const sources = item.source.split(" + ");
    return sources.every((source) => {
      const table = /^management\.db \/ ([a-z_]+)$/.exec(source)?.[1];
      return table !== undefined && datasets.includes(table);
    });
  });
}

export function learnedAgentIds(account: AppAccount, datasets: readonly string[]) {
  return AGENT_REGISTRY.filter((agent) => mayUseAgent(account, agent.id) && agent.offlineCapable
    && agent.sourceTables.some((table) => datasets.includes(table))).map((agent) => agent.id);
}

export function hasChatData(db: Database.Database, datasets: readonly string[]) {
  return datasets.some((table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)));
}
