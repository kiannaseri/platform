import "dotenv/config";
import path from "path";
import fs from "fs";
import type { AppRole } from "./security/authorization";
import { resolveAiRuntimeConfig } from "./ai/runtimeConfig";
import { appDataDir } from "./runtimePaths";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  windowsTunnel: process.env.WINDOWS_TUNNEL === "true",
  syncInbox: process.env.TSHOP_SYNC_INBOX?.trim() || null,
  companyName: process.env.COMPANY_NAME ?? "شرکت نمونه",
  dataDir: process.env.STORAGE_ROOT ? path.resolve(process.env.STORAGE_ROOT, "sources") : path.resolve(__dirname, "..", process.env.DATA_DIR ?? "../Data"),
  etlDir: path.resolve(__dirname, "..", "..", "etl"),
  // روی هاست، چیدمان پوشه‌ها با مونوریپوی لوکال فرق دارد (فقط etl/output آپلود
  // می‌شود، نه کل پوشه‌ی etl) — پس این مسیر باید قابل override با env باشد.
  etlOutputDir: process.env.STORAGE_ROOT ? path.resolve(process.env.STORAGE_ROOT, "output") : process.env.ETL_OUTPUT_DIR
    ? path.resolve(__dirname, "..", process.env.ETL_OUTPUT_DIR)
    : fs.existsSync(path.resolve(__dirname, "..", "tshop-data", "output", "management.db"))
      ? path.resolve(__dirname, "..", "tshop-data", "output")
      : path.resolve(__dirname, "..", "..", "etl", "output"),
  appDataDir,
  // مسیر فایل‌های استاتیک فرانت‌اند build‌شده (فقط روی هاست ست می‌شود؛ در حالت
  // dev لوکال فرانت‌اند از سرور Vite جداگانه سرو می‌شود و این مقدار خالی می‌ماند).
  publicDir: process.env.PUBLIC_DIR ? path.resolve(__dirname, "..", process.env.PUBLIC_DIR) : null,
  // روی هاست، پایتون/pandas نصب نیست و به شبکه‌ی داخلی شرکت (Y:\BI) هم دسترسی
  // نیست؛ پس واچر خودکار و اجرای ETL باید کاملاً غیرفعال شوند.
  etlEnabled: (process.env.ETL_ENABLED ?? "true") !== "false",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "12h",
  // ارائه‌دهنده مدل پشت یک Interface مستقل قرار دارد. هر استقرار می‌تواند بدون
  // تغییر مسیرهای دستیار، OpenAI یا یک ارائه‌دهنده سازگار را انتخاب کند.
  // نبودن کلید نیز سرور را متوقف نمی‌کند؛ تحلیل قطعی KPI/نمودار همچنان فعال است.
  ai: resolveAiRuntimeConfig(process.env),
  users: [
    {
      username: required("OWNER_USERNAME"),
      passwordHash: required("OWNER_PASSWORD_HASH"),
      displayName: required("OWNER_DISPLAY_NAME"),
      displayRole: required("OWNER_DISPLAY_ROLE"),
      role: "owner" as AppRole,
    },
  ],
};
