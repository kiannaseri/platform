let workbookQueue: Promise<void> = Promise.resolve();

/**
 * سقف هم‌زمانی و مصرف حافظه خواندن XLSX را در یک process کنترل می‌کند.
 * ایراد ترتیب metadata در ZIP مستقل از قفل است و در stableWorkbookReader رفع می‌شود.
 * پردازش دیتابیس و تحلیل‌ها همچنان مستقل باقی می‌مانند.
 */
export async function withWorkbookReadLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = workbookQueue;
  let release!: () => void;
  workbookQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
  }
}
