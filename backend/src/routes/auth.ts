import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { config } from "../config";
import { publicAccount, userAccounts } from "../security/userAccounts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { writeAudit } from "../db/auditDb";

export const authRouter = Router();

// چون سایت پابلیک می‌شود، بدون این، لاگین در برابر brute-force محافظتی ندارد.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "تعداد تلاش‌های ورود بیش از حد مجاز است؛ چند دقیقه دیگر دوباره امتحان کنید." },
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string" || username.length > 100 || password.length > 200) {
    return res.status(400).json({ error: "نام کاربری و رمز عبور الزامی است" });
  }

  const user = userAccounts().get(username);
  // Always run bcrypt.compare even on unknown username to avoid a timing
  // side-channel that reveals whether a username exists.
  const hashToCheck = user?.passwordHash ?? config.users[0].passwordHash;
  const isValid = await bcrypt.compare(password, hashToCheck);

  if (!user?.active || !isValid) {
    return res.status(401).json({ error: "نام کاربری یا رمز عبور اشتباه است" });
  }

  const token = jwt.sign(
    { sub: user.username, role: user.role, sv: user.sessionVersion },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, issuer: "tshop-management", audience: "tshop-ui" } as jwt.SignOptions
  );

  writeAudit({ actor: user.username, action: "auth.login", entityType: "session", details: { role: user.role }, ipAddress: req.ip });

  res.json({
    token,
    user: publicAccount(user),
  });
});

authRouter.get("/me", requireAuth, (req: AuthedRequest, res) => res.json(req.user));
