import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { appDataDir } from "../runtimePaths";
import { createForecastArchive } from "../analytics/forecastEvaluation";
let cached: ReturnType<typeof createForecastArchive> | null = null;
export function forecastArchive() { if (!cached) { fs.mkdirSync(appDataDir, { recursive: true }); cached = createForecastArchive(new Database(path.join(appDataDir, "forecast-archive.db"))); } return cached; }
