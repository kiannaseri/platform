import { config } from "../config";
import { TSHOP_SOURCE_FILES } from "../scripts/buildTshopData";
import { refreshTshopData } from "../services/tshopDataRefresh";

const DEBOUNCE_MS = 4000;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const sourceNames = new Set<string>(Object.values(TSHOP_SOURCE_FILES));

function scheduleRun() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    debounceTimer = null;
    console.log("[watcher] تغییر منبع TeaShop شناسایی شد؛ بازسازی دیتابیس یکپارچه آغاز شد.");
    try {
      const result = await refreshTshopData({ source: "watcher", actor: "data-watcher" });
      console.log(`[watcher] دیتابیس با نسخه ${result.dataVersion} بروزرسانی شد.`);
    } catch (error) {
      console.error("[watcher] بروزرسانی خودکار ناموفق:", error);
    }
  }, DEBOUNCE_MS);
}

// chokidar 5+ is ESM-only؛ چون بقیه‌ی بک‌اند CommonJS است، اینجا با import پویا بارگذاری می‌شود
export async function startDataWatcher() {
  const { default: chokidar } = await import("chokidar");

  const watcher = chokidar.watch(config.dataDir, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 300 },
  });

  watcher.on("all", (_event, filePath) => {
    const fileName = filePath.split(/[\\/]/).pop() ?? "";
    if (sourceNames.has(fileName)) scheduleRun();
  });

  console.log(`[watcher] در حال زیرنظرگرفتن پوشه‌ی داده: ${config.dataDir}`);
  return watcher;
}
