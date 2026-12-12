import type { AnalysisDomain } from "../analytics/analysisQuestionRouter";

export type AgentCapability = AnalysisDomain
  | "formula" | "globalVisibility" | "uploadValidation" | "adaptiveMemory" | "externalContext"
  | "executiveAdvisor" | "dataDiscovery" | "rootCause" | "decisionSupport" | "opportunity"
  | "verification" | "briefing" | "actionPlanning" | "visualization" | "organizationalMemory"
  | "inventory" | "hr" | "reporting" | "systemOperations" | "commentResponse";
export type AgentKind = "domain" | "advisory";

export interface SpecializedAgentDescriptor {
  id: string;
  title: string;
  kind: AgentKind;
  userFacing: boolean;
  capabilities: readonly AgentCapability[];
  offlineCapable: boolean;
  sourceTables: readonly string[];
  ownedSections: readonly string[];
}

const SECTION_OWNERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "sales-agent": ["sales", "ecommerce"], "customer-agent": ["basket-analysis", "horeca-customers", "customer-club"],
  "receivables-agent": ["receivables"], "targets-agent": ["targets"], "pnl-agent": ["pnl"],
  "forecast-agent": ["forecast"], "quality-agent": ["data-health"], "alert-agent": ["alerts"],
  "governance-agent": ["data-management"], "executive-advisor-agent": ["dashboard"],
  "reporting-agent": ["executive-output"], "decision-agent": ["scenario"], "system-agent": ["module-registry", "agent-operations"], "comment-agent": ["agent-lab"],
});

type AgentSeed = Omit<SpecializedAgentDescriptor, "kind" | "userFacing" | "ownedSections"> & { ownedSections?: readonly string[] };
const domain = (value: AgentSeed): SpecializedAgentDescriptor => ({ ...value, ownedSections: value.ownedSections ?? SECTION_OWNERS[value.id] ?? [], kind: "domain", userFacing: false });
const advisory = (value: AgentSeed & { userFacing?: boolean }): SpecializedAgentDescriptor => ({ ...value, ownedSections: value.ownedSections ?? SECTION_OWNERS[value.id] ?? [], kind: "advisory", userFacing: value.userFacing ?? false });

export const AGENT_REGISTRY: readonly SpecializedAgentDescriptor[] = Object.freeze([
  domain({ id: "sales-agent", title: "ایجنت فروش", capabilities: ["sales", "ecommerce", "horeca"], offlineCapable: true, sourceTables: ["sales_lines"] }),
  domain({ id: "customer-agent", title: "ایجنت مشتری و سبد", capabilities: ["club", "basket"], offlineCapable: true, sourceTables: ["club_lines", "sales_lines"] }),
  domain({ id: "receivables-agent", title: "ایجنت مطالبات", capabilities: ["receivables"], offlineCapable: true, sourceTables: ["receivables"] }),
  domain({ id: "targets-agent", title: "ایجنت تارگت", capabilities: ["targets"], offlineCapable: true, sourceTables: ["targets", "sales_lines"] }),
  domain({ id: "pnl-agent", title: "ایجنت سود و زیان", capabilities: ["pnl"], offlineCapable: true, sourceTables: ["pnl_summary", "pnl_detail"] }),
  domain({ id: "forecast-agent", title: "ایجنت آینده‌نگری", capabilities: ["forecast", "externalContext"], offlineCapable: true, sourceTables: ["sales_lines"] }),
  domain({ id: "formula-agent", title: "ایجنت فرمول و Measure", capabilities: ["formula"], offlineCapable: true, sourceTables: ["sales_lines", "receivables", "targets", "club_lines", "pnl_summary", "pnl_detail"] }),
  domain({ id: "quality-agent", title: "ایجنت سلامت داده", capabilities: ["dataHealth", "uploadValidation"], offlineCapable: true, sourceTables: ["meta"] }),
  domain({ id: "alert-agent", title: "ایجنت هشدار", capabilities: ["alerts"], offlineCapable: true, sourceTables: ["sales_lines", "receivables", "targets"] }),
  domain({ id: "governance-agent", title: "ایجنت حاکمیت داده", capabilities: ["globalVisibility", "adaptiveMemory"], offlineCapable: true, sourceTables: ["governance.db"] }),
  domain({ id: "inventory-agent", title: "ایجنت موجودی و انبار", capabilities: ["inventory"], offlineCapable: true, sourceTables: ["inventory", "sales_lines"], ownedSections: ["inventory"] }),
  domain({ id: "hr-agent", title: "ایجنت منابع انسانی", capabilities: ["hr"], offlineCapable: true, sourceTables: ["hr", "sales_lines"], ownedSections: ["hr"] }),
  domain({ id: "reporting-agent", title: "ایجنت گزارش‌سازی", capabilities: ["reporting", "visualization"], offlineCapable: true, sourceTables: ["meta"] }),
  domain({ id: "system-agent", title: "ایجنت عملیات سیستم", capabilities: ["systemOperations", "uploadValidation"], offlineCapable: true, sourceTables: ["meta", "governance.db"] }),
  domain({ id: "comment-agent", title: "ایجنت پاسخ به کامنت", capabilities: ["commentResponse", "actionPlanning"], offlineCapable: true, sourceTables: ["comments.db", "governance.db"] }),

  advisory({ id: "executive-advisor-agent", title: "دستیار ارشد مدیر", userFacing: true, capabilities: ["executiveAdvisor"], offlineCapable: true, sourceTables: [] }),
  advisory({ id: "data-navigator-agent", title: "ایجنت کشف و دسترسی داده", capabilities: ["dataDiscovery"], offlineCapable: true, sourceTables: ["sales_lines", "receivables", "targets", "club_lines", "pnl_summary", "pnl_detail", "meta"] }),
  advisory({ id: "diagnostic-agent", title: "ایجنت تحلیل علت ریشه‌ای", capabilities: ["rootCause"], offlineCapable: true, sourceTables: ["sales_lines", "receivables", "targets", "club_lines", "pnl_summary", "pnl_detail"] }),
  advisory({ id: "decision-agent", title: "ایجنت تصمیم‌یار و سناریوساز", capabilities: ["decisionSupport"], offlineCapable: true, sourceTables: ["sales_lines", "receivables", "targets", "club_lines", "pnl_summary", "pnl_detail"] }),
  advisory({ id: "opportunity-agent", title: "ایجنت فرصت‌یابی", capabilities: ["opportunity"], offlineCapable: true, sourceTables: ["sales_lines", "club_lines", "targets"] }),
  advisory({ id: "verifier-agent", title: "ایجنت کنترل و راستی‌آزمایی", capabilities: ["verification"], offlineCapable: true, sourceTables: [] }),
  advisory({ id: "briefing-agent", title: "ایجنت گزارش و جلسه مدیریتی", capabilities: ["briefing"], offlineCapable: true, sourceTables: [] }),
  advisory({ id: "action-agent", title: "ایجنت اقدام و پیگیری", capabilities: ["actionPlanning"], offlineCapable: true, sourceTables: ["governance.db"] }),
  advisory({ id: "visualization-agent", title: "ایجنت روایت و مصورسازی", capabilities: ["visualization"], offlineCapable: true, sourceTables: [] }),
  advisory({ id: "memory-agent", title: "ایجنت حافظه سازمانی", capabilities: ["organizationalMemory", "adaptiveMemory"], offlineCapable: true, sourceTables: ["governance.db"] }),
  advisory({ id: "external-intelligence-agent", title: "ایجنت هوشمندی محیط کسب‌وکار", capabilities: ["externalContext"], offlineCapable: true, sourceTables: ["governance.db"] }),
]);

export function agentsForDomains(domains: readonly AnalysisDomain[]): SpecializedAgentDescriptor[] {
  return AGENT_REGISTRY.filter((agent) => agent.kind === "domain" && agent.capabilities.some((capability) => domains.includes(capability as AnalysisDomain)));
}
