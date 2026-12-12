import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { TSHOP_SOURCE_FILES, type TshopSourceKey } from "../scripts/buildTshopData";

export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const keys = Object.keys(TSHOP_SOURCE_FILES) as TshopSourceKey[];
const exportId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const sha256 = /^[a-f0-9]{64}$/;
const generationId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function sourceGenerationPath(sourceRoot: string, generation: string): string {
  if (!generationId.test(generation)) throw new Error("شناسه نسخه فایل‌های مرجع معتبر نیست.");
  return path.join(sourceRoot, ".generations", generation);
}

export function isGenerationBackupName(name: string): boolean {
  const [folder, generation, fileName, extra] = name.split("/");
  return folder === ".generations" && generationId.test(generation ?? "") && extra === undefined
    && Object.values(TSHOP_SOURCE_FILES).some((registered) => registered === fileName);
}

async function regularFile(filePath: string, limit: number): Promise<Buffer> {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > limit) {
    throw new Error("نوع یا حجم فایل منبع خودکار معتبر نیست.");
  }
  // Bounded even if the exporter violates the immutable batch contract.
  const file = await fs.open(filePath, "r");
  try {
    const bytes = Buffer.allocUnsafe(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const { bytesRead } = await file.read(bytes, offset, stat.size - offset, offset);
      if (!bytesRead) throw new Error("اندازه فایل در زمان دریافت تغییر کرده است.");
      offset += bytesRead;
    }
    if ((await file.stat()).size !== stat.size) throw new Error("اندازه فایل در زمان دریافت تغییر کرده است.");
    return bytes;
  } finally { await file.close(); }
}

export async function readScheduledExport(inbox: string) {
  const manifest = JSON.parse((await regularFile(path.join(inbox, "latest.json"), 8192)).toString("utf8").replace(/^\uFEFF/, "")) as {
    schemaVersion?: unknown; batchId?: unknown; sha256?: Partial<Record<TshopSourceKey, unknown>>;
  } | null;
  if (manifest?.schemaVersion !== 1 || typeof manifest.batchId !== "string" || !exportId.test(manifest.batchId)
      || !manifest.sha256 || Object.keys(manifest.sha256).length !== keys.length) {
    throw new Error("مانیفست خروجی خودکار معتبر نیست.");
  }
  const hashes = keys.map((key) => manifest.sha256![key]);
  if (!hashes.every((hash): hash is string => typeof hash === "string" && sha256.test(hash))) {
    throw new Error("اثر انگشت فایل‌های خروجی ناقص یا نامعتبر است.");
  }
  const directory = path.join(inbox, manifest.batchId);
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("پوشه بسته خروجی معتبر نیست.");
  return { directory, hashes, fingerprint: createHash("sha256").update(hashes.join(":")).digest("hex") };
}

export async function stageScheduledExport(
  batch: Awaited<ReturnType<typeof readScheduledExport>>,
  sourcesRoot: string,
  validate: (key: TshopSourceKey, workbook: Buffer) => Promise<void>,
) {
  const generation = randomUUID();
  const directory = sourceGenerationPath(sourcesRoot, generation);
  await fs.mkdir(directory, { recursive: true });
  try {
    for (const [index, key] of keys.entries()) {
      const name = TSHOP_SOURCE_FILES[key];
      const workbook = await regularFile(path.join(batch.directory, name), MAX_SOURCE_BYTES);
      if (createHash("sha256").update(workbook).digest("hex") !== batch.hashes[index]) {
        throw new Error("اثر انگشت فایل منبع با مانیفست خروجی مطابقت ندارد.");
      }
      await validate(key, workbook);
      await fs.writeFile(path.join(directory, name), workbook, { flag: "wx" });
    }
    return { generation, directory, fingerprint: batch.fingerprint };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
