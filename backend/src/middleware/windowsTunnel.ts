import { isIP } from "node:net";
import type { RequestHandler } from "express";

export function createTunnelOriginGuard(publicOrigin: string): RequestHandler {
  const origin = new URL(publicOrigin);
  if (origin.protocol !== "https:" || origin.origin !== publicOrigin || origin.username || origin.password) {
    throw new Error("WINDOWS_TUNNEL requires CORS_ORIGIN to be one canonical HTTPS origin");
  }
  return (req, res, next) => {
    // The listener is loopback-only. Ingress must be the local cloudflared service.
    const clientIp = req.header("cf-connecting-ip")?.trim();
    delete req.headers["x-forwarded-for"];
    delete req.headers["x-forwarded-host"];
    delete req.headers["x-forwarded-proto"];
    if (req.path === "/api/health" && !clientIp && /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.header("host") ?? "")) {
      return next();
    }
    if (!clientIp || !isIP(clientIp) || req.header("host")?.toLowerCase() !== origin.host || req.header("x-original-url")) {
      return res.status(403).json({ error: "دسترسی مستقیم به مبدأ مجاز نیست." });
    }
    req.headers["x-forwarded-for"] = clientIp;
    req.headers["x-forwarded-proto"] = "https";
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
  };
}
