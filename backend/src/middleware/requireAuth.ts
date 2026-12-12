import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import type { Permission } from "../security/authorization";
import { publicAccount, userAccounts, type AppAccount } from "../security/userAccounts";
import { withRequestAccount } from "../ai/tokenBudget";

export interface AuthedRequest extends Request {
  user?: AppAccount;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: "لازم است وارد شوید" });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret, { issuer: "tshop-management", audience: "tshop-ui" }) as jwt.JwtPayload;
    const account = typeof payload.sub === "string" ? userAccounts().get(payload.sub) : undefined;
    if (!account?.active || payload.role !== account.role || (payload.sv ?? 0) !== account.sessionVersion) {
      return res.status(401).json({ error: "توکن نامعتبر یا منقضی‌شده" });
    }
    req.user = publicAccount(account);
  } catch {
    return res.status(401).json({ error: "توکن نامعتبر یا منقضی‌شده" });
  }
  return withRequestAccount(req.user, next);
}

export function requirePermission(permission: Permission) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "لازم است وارد شوید" });
    if (!req.user.permissions.includes(permission)) {
      return res.status(403).json({ error: "برای انجام این عملیات دسترسی کافی ندارید" });
    }
    next();
  };
}
