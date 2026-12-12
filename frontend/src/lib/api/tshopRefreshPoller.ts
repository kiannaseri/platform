import type { TshopRefreshStatus } from "./dataManagementApi";

export interface TshopRefreshPollingOptions {
  fetchStatus: () => Promise<TshopRefreshStatus>;
  onStatus: (status: TshopRefreshStatus) => void;
  onTransientError?: (consecutiveFailures: number, error: unknown) => void;
  onTimeout?: () => void;
  isCancelled?: () => boolean;
  intervalMs?: number;
  maxDurationMs?: number;
  wait?: (milliseconds: number) => Promise<void>;
}

const delay = (milliseconds: number) => new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

/**
 * وضعیت بازسازی را به‌صورت ترتیبی پیگیری می‌کند. درخواست بعدی فقط پس از پایان
 * درخواست قبلی ساخته می‌شود؛ بنابراین پاسخ یا خطای قدیمی نمی‌تواند نتیجه‌ی
 * موفق جدیدتر را در رابط کاربری بازنویسی کند.
 */
export async function pollTshopRefreshStatus(options: TshopRefreshPollingOptions): Promise<TshopRefreshStatus | null> {
  const intervalMs = options.intervalMs ?? 2_000;
  const maxDurationMs = options.maxDurationMs ?? 20 * 60_000;
  const wait = options.wait ?? delay;
  const startedAt = Date.now();
  let consecutiveFailures = 0;

  while (!options.isCancelled?.() && Date.now() - startedAt < maxDurationMs) {
    await wait(intervalMs);
    if (options.isCancelled?.()) return null;

    try {
      const status = await options.fetchStatus();
      if (options.isCancelled?.()) return null;
      consecutiveFailures = 0;
      options.onStatus(status);
      if (!status.inProgress) return status;
    } catch (error) {
      if (options.isCancelled?.()) return null;
      consecutiveFailures += 1;
      options.onTransientError?.(consecutiveFailures, error);
      // پس از خطای شبکه فاصله را بیشتر می‌کنیم تا Render زیر بار ETL با درخواست‌های
      // تکراری اشباع نشود. حلقه همچنان نتیجه‌ی واقعی job را پیگیری می‌کند.
      await wait(Math.min(intervalMs * consecutiveFailures, 10_000));
    }
  }

  if (!options.isCancelled?.()) options.onTimeout?.();
  return null;
}
