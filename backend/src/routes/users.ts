import { Router } from "express";
import bcrypt from "bcryptjs";
import { AGENT_REGISTRY } from "../ai/agentRegistry";
import { agentTokenSubject, tokenBudget, tokenMonth, userTokenSubject } from "../ai/tokenBudget";
import { writeAudit } from "../db/auditDb";
import { requirePermission, type AuthedRequest } from "../middleware/requireAuth";
import { permissionsForRole, type AppRole, type Permission } from "../security/authorization";
import { CHAT_SECTIONS, DEFAULT_MONTHLY_TOKENS, accountKey, userAccounts, type ChatSection, type UserPolicy } from "../security/userAccounts";

export const usersRouter = Router();
usersRouter.use(requirePermission("users:manage"));

const agentIds = AGENT_REGISTRY.map((agent) => agent.id);
const MAX_LIMIT = 100_000_000;
const limit = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= MAX_LIMIT;
const label = (value: unknown, max: number): value is string => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
const validPassword = (value: unknown): value is string => typeof value === "string" && value.trim().length >= 10 && Buffer.byteLength(value, "utf8") <= 72;
const list = <T extends string>(value: unknown, allowed: readonly T[]): value is T[] =>
  Array.isArray(value) && value.length <= allowed.length && value.every((item) => typeof item === "string" && allowed.includes(item as T));
const editablePermissions = (role: AppRole) => permissionsForRole(role).filter((permission) => permission !== "assistant:use");

function parsePolicy(body: Record<string, unknown>, role: AppRole): UserPolicy | null {
  const sections = Object.keys(CHAT_SECTIONS) as ChatSection[];
  if (!list(body.permissions, editablePermissions(role)) || typeof body.chatEnabled !== "boolean" || !limit(body.monthlyTokens)
    || body.chatSections !== null && !list(body.chatSections, sections)
    || body.agentIds !== null && !list(body.agentIds, agentIds)) return null;
  const permissions: Permission[] = [...new Set(body.permissions)];
  if (body.chatEnabled) permissions.push("assistant:use");
  return {
    permissions,
    chatEnabled: body.chatEnabled,
    chatSections: body.chatSections === null ? null : [...new Set(body.chatSections)],
    agentIds: body.agentIds === null ? null : [...new Set(body.agentIds)],
    monthlyTokens: body.monthlyTokens,
  };
}

function recordChange(req: AuthedRequest, action: string, username: string) {
  writeAudit({ actor: req.user!.username, action, entityType: "user-access", entityId: username, ipAddress: req.ip });
}

usersRouter.get("/", (_req, res) => {
  const usage = tokenBudget();
  res.json({
    period: tokenMonth(),
    accounts: userAccounts().list().map((user) => ({ ...user, usedTokens: usage.used(userTokenSubject(user.username)) })),
    agents: AGENT_REGISTRY.map(({ id, title, capabilities }) => ({
      id, title, allowedForNonOwner: !capabilities.includes("pnl"), usedTokens: usage.used(agentTokenSubject(id)),
    })),
    sections: Object.entries(CHAT_SECTIONS).map(([id, section]) => ({ id, label: section.label })),
    permissions: editablePermissions("admin"),
    defaultMonthlyTokens: DEFAULT_MONTHLY_TOKENS,
    ai: { ...usage.policy(), systemUsedTokens: usage.used("system") },
  });
});

usersRouter.put("/ai-settings", (req: AuthedRequest, res) => {
  const { learningEnabled, systemMonthlyTokens, agentLimits } = req.body ?? {};
  const entries = agentLimits && typeof agentLimits === "object" && !Array.isArray(agentLimits) ? Object.entries(agentLimits) : null;
  if (typeof learningEnabled !== "boolean" || !limit(systemMonthlyTokens)
    || !entries || entries.some(([id, value]) => !agentIds.includes(id) || !limit(value))) {
    return res.status(400).json({ error: "تنظیمات سقف توکن یا یادگیری معتبر نیست." });
  }
  const parsedLimits = Object.fromEntries(entries.filter((entry): entry is [string, number] => limit(entry[1])));
  tokenBudget().setPolicy({ learningEnabled, systemMonthlyTokens, agentLimits: parsedLimits });
  recordChange(req, "users.ai-settings.changed", "ai-policy");
  return res.json({ ok: true });
});

usersRouter.post("/", async (req: AuthedRequest, res) => {
  const { username, displayName, role, password } = req.body ?? {};
  const normalized = typeof username === "string" ? username.trim().normalize("NFKC") : "";
  if (!/^[\p{L}\p{N}_.-]{3,48}$/u.test(normalized) || !label(displayName, 100)
    || role !== "admin" && role !== "development" || !validPassword(password)) {
    return res.status(400).json({ error: "نام کاربری، نام نمایشی، نقش یا رمز معتبر نیست. رمز دست‌کم ۱۰ نویسه باشد." });
  }
  const policy = parsePolicy(req.body, role);
  if (!policy) return res.status(400).json({ error: "سقف توکن یا دسترسی‌های انتخاب‌شده معتبر نیست." });
  const passwordHash = await bcrypt.hash(password, 12);
  if (userAccounts().get(normalized) || accountKey(normalized) === "owner") {
    return res.status(409).json({ error: "این نام کاربری قبلاً ثبت شده است." });
  }
  const user = userAccounts().create({
    ...policy, username: normalized, displayName: displayName.trim(), role, passwordHash, active: true,
    displayRole: role === "admin" ? "مدیر" : "توسعه",
  });
  recordChange(req, "users.created", user.username);
  return res.status(201).json(user);
});

usersRouter.put("/:username", async (req: AuthedRequest, res) => {
  const current = userAccounts().get(String(req.params.username));
  if (!current) return res.status(404).json({ error: "حساب پیدا نشد." });
  if (current.role === "owner") return res.status(403).json({ error: "حساب اصلی Owner دسترسی کامل دارد." });
  const { displayName, password, active } = req.body ?? {};
  const policy = parsePolicy(req.body ?? {}, current.role);
  if (!policy || !label(displayName, 100) || typeof active !== "boolean" || password !== undefined && !validPassword(password)) {
    return res.status(400).json({ error: "نام نمایشی، رمز یا تنظیمات دسترسی معتبر نیست." });
  }
  const passwordHash = password === undefined ? undefined : await bcrypt.hash(password, 12);
  const account = userAccounts().update(current.username, { ...policy, displayName: displayName.trim(), displayRole: current.displayRole, active, passwordHash });
  if (!account) return res.status(404).json({ error: "حساب پیدا نشد." });
  recordChange(req, passwordHash ? "users.password.reset" : "users.updated", account.username);
  return res.json(account);
});
