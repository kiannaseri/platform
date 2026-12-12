import type Database from "better-sqlite3";

export type VisibilityDimension = "product_group" | "product" | "center" | "person" | "customer";

export interface VisibilityRule {
  id?: number;
  dimension: VisibilityDimension;
  value: string;
  active: boolean;
}

export interface VisibilityCatalog {
  groups: string[];
  products: string[];
  centers: string[];
  people: string[];
  customers: string[];
}

export interface GlobalVisibilityCommand {
  action: "hide" | "unhide";
  scope: "global";
  rules: Array<{ dimension: VisibilityDimension; value: string; label: string }>;
}

export function normalizeGovernanceValue(value: string): string {
  return value.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

export function parseGlobalVisibilityCommand(message: string, catalog: VisibilityCatalog): GlobalVisibilityCommand | null {
  const text = normalizeGovernanceValue(message);
  const globalIntent = /(سراسری|همه\s*(?:جا|گزارش|صفحه)|تمام\s*(?:پلتفرم|گزارش|صفحه)|هیچ\s*جای|کلا|کل[یی]\s*(?:پلتفرم|گزارش)|از\s*گزارش[‌ ]?ها)/.test(text);
  const hideIntent = /(هاید|مخفی|نمایش\s*نده|حذف\s*کن|کنار\s*بگذار)/.test(text);
  const unhideIntent = /(آشکار|نمایش\s*بده|برگردان|رفع\s*(?:مخفی|حذف)|از\s*حالت\s*مخفی)/.test(text);
  if (!globalIntent || (!hideIntent && !unhideIntent)) return null;

  const specs: Array<{ dimension: VisibilityDimension; label: string; values: string[] }> = [
    { dimension: "product_group", label: "گروه کالا", values: catalog.groups },
    { dimension: "product", label: "محصول", values: catalog.products },
    { dimension: "center", label: "مرکز فروش", values: catalog.centers },
    { dimension: "person", label: "کارمند", values: catalog.people },
    { dimension: "customer", label: "مشتری", values: catalog.customers },
  ];
  const seen = new Set<string>();
  const rules: GlobalVisibilityCommand["rules"] = [];
  const explicitGroupList = text.match(/گروه\s*کالا(?:ی)?\s+(.+?)\s+(?:را|رو)\s+(?:کلا|از|در|برای|مخفی|هاید|حذف)/)?.[1];
  if (explicitGroupList) {
    for (const raw of explicitGroupList.split(/(?:\s*[،,]\s*|\s+(?:و|یا)\s+)/).map((item) => item.replace(/[«»"']/g, "").trim()).filter(Boolean)) {
      const key = `product_group:${normalizeGovernanceValue(raw)}`;
      if (!seen.has(key)) {
        seen.add(key);
        rules.push({ dimension: "product_group", value: raw, label: "گروه کالا" });
      }
    }
  }
  for (const spec of specs) {
    for (const value of [...spec.values].sort((a, b) => b.length - a.length)) {
      const key = `${spec.dimension}:${normalizeGovernanceValue(value)}`;
      if (!value || seen.has(key) || !text.includes(normalizeGovernanceValue(value))) continue;
      seen.add(key);
      rules.push({ dimension: spec.dimension, value, label: spec.label });
    }
  }
  if (!rules.length) return null;
  return { action: unhideIntent ? "unhide" : "hide", scope: "global", rules };
}

function tableExists(db: Database.Database, table: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
}

function changes(db: Database.Database, sql: string, value: string): number {
  return tableExists(db, sql.match(/(?:FROM|DELETE FROM)\s+(\w+)/i)?.[1] ?? "") ? db.prepare(sql).run(value).changes : 0;
}

export function applyVisibilityRules(db: Database.Database, rules: readonly VisibilityRule[]): { removed: Record<string, number> } {
  const removed: Record<string, number> = { sales_lines: 0, club_invoices: 0, club_lines: 0, pnl_detail: 0, targets: 0, receivables: 0 };
  const apply = db.transaction(() => {
    for (const rule of rules.filter((item) => item.active)) {
      const value = rule.value.trim();
      if (!value) continue;
      if (rule.dimension === "product_group" && tableExists(db, "sales_lines")) {
        db.exec("CREATE TEMP TABLE IF NOT EXISTS governance_hidden_products(product_code TEXT, product_name TEXT)");
        db.prepare("DELETE FROM governance_hidden_products").run();
        db.prepare("INSERT INTO governance_hidden_products SELECT DISTINCT product_code, product_name FROM sales_lines WHERE TRIM(product_group)=TRIM(?)").run(value);
        if (tableExists(db, "club_lines")) removed.club_lines += db.prepare("DELETE FROM club_lines WHERE product_code IN (SELECT product_code FROM governance_hidden_products WHERE product_code<>'') OR product_name IN (SELECT product_name FROM governance_hidden_products WHERE product_name<>'')").run().changes;
        if (tableExists(db, "pnl_detail")) removed.pnl_detail += db.prepare("DELETE FROM pnl_detail WHERE product_code IN (SELECT product_code FROM governance_hidden_products WHERE product_code<>'') OR product_name IN (SELECT product_name FROM governance_hidden_products WHERE product_name<>'')").run().changes;
        removed.targets += changes(db, "DELETE FROM targets WHERE TRIM(product_group)=TRIM(?)", value);
        removed.sales_lines += changes(db, "DELETE FROM sales_lines WHERE TRIM(product_group)=TRIM(?)", value);
      } else if (rule.dimension === "product") {
        removed.sales_lines += changes(db, "DELETE FROM sales_lines WHERE TRIM(product_name)=TRIM(?)", value);
        removed.club_lines += changes(db, "DELETE FROM club_lines WHERE TRIM(product_name)=TRIM(?)", value);
        removed.pnl_detail += changes(db, "DELETE FROM pnl_detail WHERE TRIM(product_name)=TRIM(?)", value);
      } else if (rule.dimension === "center") {
        removed.sales_lines += changes(db, "DELETE FROM sales_lines WHERE TRIM(center)=TRIM(?)", value);
        removed.club_lines += changes(db, "DELETE FROM club_lines WHERE TRIM(center)=TRIM(?)", value);
        removed.pnl_detail += changes(db, "DELETE FROM pnl_detail WHERE TRIM(center)=TRIM(?)", value);
        removed.targets += changes(db, "DELETE FROM targets WHERE TRIM(entity)=TRIM(?)", value);
        if (tableExists(db, "targets") && tableExists(db, "cashier_target_branches")) {
          removed.targets += db.prepare(`DELETE FROM targets WHERE rowid IN
            (SELECT target_rowid FROM cashier_target_branches WHERE TRIM(center)=TRIM(?))`).run(value).changes;
        }
      } else if (rule.dimension === "person") {
        removed.sales_lines += changes(db, "DELETE FROM sales_lines WHERE TRIM(employee)=TRIM(?)", value);
        removed.club_lines += changes(db, "DELETE FROM club_lines WHERE TRIM(cashier)=TRIM(?)", value);
        removed.pnl_detail += changes(db, "DELETE FROM pnl_detail WHERE TRIM(person)=TRIM(?)", value);
        removed.targets += changes(db, "DELETE FROM targets WHERE TRIM(entity)=TRIM(?)", value);
        removed.receivables += changes(db, "DELETE FROM receivables WHERE TRIM(visitor)=TRIM(?)", value);
      } else if (rule.dimension === "customer") {
        removed.sales_lines += changes(db, "DELETE FROM sales_lines WHERE TRIM(customer_name)=TRIM(?)", value);
        removed.club_lines += changes(db, "DELETE FROM club_lines WHERE TRIM(customer_name)=TRIM(?)", value);
        removed.pnl_detail += changes(db, "DELETE FROM pnl_detail WHERE TRIM(customer_name)=TRIM(?)", value);
        removed.receivables += changes(db, "DELETE FROM receivables WHERE TRIM(customer_name)=TRIM(?)", value);
      }
    }
    if (tableExists(db, "club_invoices") && tableExists(db, "club_lines")) {
      removed.club_invoices += db.prepare("DELETE FROM club_invoices WHERE NOT EXISTS (SELECT 1 FROM club_lines WHERE club_lines.invoice_key=club_invoices.invoice_key)").run().changes;
    }
  });
  apply();
  return { removed };
}
