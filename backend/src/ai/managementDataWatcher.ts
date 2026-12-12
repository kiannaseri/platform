import path from "node:path";
import { config } from "../config";
import { managementDb } from "../db";
import { readDataVersion } from "./analysisBootstrap";
import { notifyDataChanged } from "./dataChangeEvents";
import { createManagementDataChangeHandler } from "./managementDataChangeHandler";

function safelyReadCurrentVersion(): string | null {
  try {
    return readDataVersion(managementDb());
  } catch {
    return null;
  }
}

export async function startManagementDataWatcher() {
  const { default: chokidar } = await import("chokidar");
  const databasePath = path.join(config.etlOutputDir, "management.db");
  const handleChange = createManagementDataChangeHandler({
    initialVersion: safelyReadCurrentVersion(),
    readVersion: safelyReadCurrentVersion,
    notify: notifyDataChanged,
  });
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void handleChange().catch((error) => console.error("[management-data-watcher] analysis trigger failed", error));
    }, 1200);
  };

  const watcher = chokidar.watch(databasePath, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 800, pollInterval: 200 },
  });
  watcher.on("add", schedule);
  watcher.on("change", schedule);
  console.log(`[management-data-watcher] watching: ${databasePath}`);
  return watcher;
}
