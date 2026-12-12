import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "../config";
import { permissionsForRole, type AppRole, type Permission } from "./authorization";

export const DEFAULT_MONTHLY_TOKENS = 250_000;
export const CHAT_SECTIONS = {
  sales: { label: "فروش، ایکامرس، سبد خرید و هورکا", datasets: ["sales_lines"] },
  targets: { label: "تارگت‌های ثبت‌شده", datasets: ["targets"] },
  club: { label: "باشگاه مشتریان", datasets: ["club_lines", "club_invoices"] },
  receivables: { label: "ماندهٔ مطالبات", datasets: ["receivables"] },
} as const;
export type ChatSection = keyof typeof CHAT_SECTIONS;

export interface UserPolicy {
  permissions: Permission[];
  chatEnabled: boolean;
  chatSections: ChatSection[] | null;
  agentIds: string[] | null;
  monthlyTokens: number | null;
}

export interface AppAccount extends UserPolicy {
  username: string;
  displayName: string;
  displayRole: string;
  role: AppRole;
  active: boolean;
  sessionVersion: number;
}

type AccountSeed = Pick<AppAccount, "username" | "displayName" | "displayRole" | "role"> & { passwordHash: string };
type Account = AppAccount & { passwordHash: string };
type Row = Omit<Account, keyof UserPolicy | "active"> & { active: number; policy: string };
type NewAccount = Omit<Account, "sessionVersion">;

export const accountKey = (name: string) => name.trim().normalize("NFKC").toLowerCase();

export function defaultUserPolicy(role: AppRole): UserPolicy {
  return {
    permissions: [...permissionsForRole(role)], chatEnabled: true, chatSections: null, agentIds: null,
    monthlyTokens: role === "owner" ? null : DEFAULT_MONTHLY_TOKENS,
  };
}

function policyOf(account: UserPolicy): UserPolicy {
  return {
    permissions: account.permissions, chatEnabled: account.chatEnabled, chatSections: account.chatSections,
    agentIds: account.agentIds, monthlyTokens: account.monthlyTokens,
  };
}

function fromRow(row: Row): Account {
  const { policy: rawPolicy, active, ...identity } = row;
  const policy = identity.role === "owner" ? defaultUserPolicy("owner") : JSON.parse(rawPolicy) as UserPolicy;
  const permitted = new Set(permissionsForRole(identity.role));
  const permissions = policy.permissions.filter((permission) => permitted.has(permission)
    && (permission !== "assistant:use" || policy.chatEnabled && policy.permissions.includes("dashboard:read")));
  return { ...identity, ...policy, permissions, active: active === 1 };
}

export function publicAccount({ passwordHash: _hash, ...account }: Account): AppAccount { return account; }

export function createAccountStore(db: Database.Database, seeds: readonly AccountSeed[]) {
  db.exec(`CREATE TABLE IF NOT EXISTS user_accounts (
    username_key TEXT PRIMARY KEY, username TEXT NOT NULL, displayName TEXT NOT NULL,
    displayRole TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','admin','development')),
    passwordHash TEXT NOT NULL, active INTEGER NOT NULL, sessionVersion INTEGER NOT NULL DEFAULT 0, policy TEXT NOT NULL
  )`);
  const read = db.prepare("SELECT username,displayName,displayRole,role,passwordHash,active,sessionVersion,policy FROM user_accounts WHERE username_key=?");
  const rows = db.prepare("SELECT username,displayName,displayRole,role,passwordHash,active,sessionVersion,policy FROM user_accounts ORDER BY role='owner' DESC, username_key");
  const insert = db.prepare(`INSERT INTO user_accounts(username_key,username,displayName,displayRole,role,passwordHash,active,policy)
    VALUES (@key,@username,@displayName,@displayRole,@role,@passwordHash,@active,@policy)`);
  const insertAccount = (account: NewAccount) => insert.run({
    ...account, key: accountKey(account.username), active: Number(account.active), policy: JSON.stringify(policyOf(account)),
  });
  db.transaction(() => {
    // First launch imports the three configured identities. Later environment
    // changes cannot recreate an account the Owner has already disabled.
    if (rows.get()) return;
    for (const seed of seeds) insertAccount({ ...seed, ...defaultUserPolicy(seed.role), active: true });
  }).immediate();

  const get = (username: string) => {
    const row = read.get(accountKey(username)) as Row | undefined;
    return row && fromRow(row);
  };
  return {
    get,
    list: () => (rows.all() as Row[]).map((row) => publicAccount(fromRow(row))),
    create(account: NewAccount) {
      if (account.role === "owner") throw new Error("owner-protected");
      insertAccount(account);
      return publicAccount(get(account.username)!);
    },
    update(username: string, patch: Omit<NewAccount, "username" | "role" | "passwordHash"> & { passwordHash?: string }) {
      return db.transaction(() => {
        const current = get(username);
        if (!current || current.role === "owner") return null;
        const changedSession = patch.passwordHash !== undefined || patch.active !== current.active;
        db.prepare(`UPDATE user_accounts SET displayName=@displayName, displayRole=@displayRole, active=@active,
          passwordHash=@passwordHash, sessionVersion=sessionVersion+@bump, policy=@policy WHERE username_key=@key`).run({
          ...patch, key: accountKey(username), active: Number(patch.active), bump: Number(changedSession),
          passwordHash: patch.passwordHash ?? current.passwordHash, policy: JSON.stringify(policyOf(patch)),
        });
        return publicAccount(get(username)!);
      }).immediate();
    },
  };
}

let instance: ReturnType<typeof createAccountStore> | undefined;
export function userAccounts() {
  if (!instance) {
    fs.mkdirSync(config.appDataDir, { recursive: true });
    const db = new Database(path.join(config.appDataDir, "user-accounts.db"));
    db.pragma("journal_mode = WAL");
    instance = createAccountStore(db, config.users.filter(user => user.role === "owner"));
  }
  return instance;
}
