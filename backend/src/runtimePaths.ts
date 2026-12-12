import path from "node:path";

export const appDataDir = process.env.STORAGE_ROOT ? path.resolve(process.env.STORAGE_ROOT, "app") : process.env.APP_DATA_DIR
  ? path.resolve(__dirname, "..", process.env.APP_DATA_DIR)
  : path.resolve(__dirname, "..", "data");
