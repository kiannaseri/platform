import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import {
  AlertTriangle, Boxes, Coffee, Crown, DatabaseZap, Gauge, Globe2, HeartHandshake, LineChart,
  Medal, Network, Settings2, ShoppingBasket, ShoppingCart, Target, Telescope, Wallet, FileBarChart, FlaskConical, BrainCircuit, ScanSearch, Shield,
} from "lucide-react";
import { isModuleEnabled, moduleManifest, type ModuleManifestItem } from "./moduleManifest";

const pages: Record<string, LazyExoticComponent<ComponentType>> = {
  dashboard: lazy(() => import("../pages/DashboardHome")),
  sales: lazy(() => import("../pages/sales/SalesPage")),
  "competitive-intelligence": lazy(() => import("../pages/market/CompetitiveIntelligencePage")),
  ecommerce: lazy(() => import("../pages/sales/EcommercePage")),
  "basket-analysis": lazy(() => import("../pages/sales/BasketAnalysisPage")),
  targets: lazy(() => import("../pages/targets/TargetsPage")),
  "sales-scorecards": lazy(() => import("../pages/sales/SalesScorecardsPage")),
  "horeca-customers": lazy(() => import("../pages/customers/HorecaCustomersPage")),
  "customer-club": lazy(() => import("../pages/customers/CustomerClubPage")),
  stock: lazy(() => import("../pages/stock/StockPage")),
  receivables: lazy(() => import("../pages/receivables/ReceivablesPage")),
  pnl: lazy(() => import("../pages/pnl/PnlPage")),
  alerts: lazy(() => import("../pages/alerts/AlertsPage")),
  forecast: lazy(() => import("../pages/forecast/ForecastPage")),
  scenario: lazy(() => import("../pages/analytics/ScenarioPlannerPage")),
  "executive-output": lazy(() => import("../pages/analytics/ExecutiveOutputPage")),
  "data-health": lazy(() => import("../pages/admin/DataHealthPage")),
  "module-registry": lazy(() => import("../pages/admin/ModuleRegistryPage")),
  "data-management": lazy(() => import("../pages/admin/DataManagementPage")),
  "agent-lab": lazy(() => import("../pages/admin/AgentChatLabPage")),
  "agent-operations": lazy(() => import("../pages/admin/AgentOperationsPage")),
  "user-access": lazy(() => import("../pages/admin/UserAccessPage")),
};

const icons: Record<string, ComponentType<{ size?: number }>> = {
  dashboard: Gauge, sales: ShoppingCart, receivables: Wallet,
  ecommerce: Globe2, "basket-analysis": ShoppingBasket, targets: Target, "sales-scorecards": Medal,
  "horeca-customers": Coffee, "customer-club": Crown,
  pnl: LineChart, alerts: AlertTriangle, forecast: Telescope,
  scenario: Settings2, "data-health": HeartHandshake, "module-registry": Network,
  "executive-output": FileBarChart,
  "data-management": DatabaseZap,
  "competitive-intelligence": ScanSearch,
  "agent-lab": FlaskConical,
  "agent-operations": BrainCircuit,
  "user-access": Shield,
};

export interface RegisteredModule extends ModuleManifestItem {
  icon: ComponentType<{ size?: number }>;
  enabled: boolean;
  page?: LazyExoticComponent<ComponentType>;
}

export const moduleRegistry: readonly RegisteredModule[] = Object.freeze(moduleManifest.map((item) => ({
  ...item,
  requiredPermission: item.requiredPermission ?? "dashboard:read",
  icon: icons[item.id] ?? Boxes,
  page: pages[item.id],
  enabled: isModuleEnabled(item),
})));

export const activeRouteModules = moduleRegistry.filter((item) => item.enabled && item.path && item.page);
