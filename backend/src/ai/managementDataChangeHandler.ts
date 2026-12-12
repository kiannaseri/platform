import type { DataChangeEvent } from "./analysisTypes";

interface ManagementDataChangeHandlerOptions {
  initialVersion: string | null;
  readVersion: () => string | null;
  notify: (event: DataChangeEvent) => Promise<void>;
}

export function createManagementDataChangeHandler(options: ManagementDataChangeHandlerOptions) {
  let observedVersion = options.initialVersion;
  return async function handleChange(): Promise<void> {
    const currentVersion = options.readVersion();
    if (!currentVersion || currentVersion === observedVersion) return;
    observedVersion = currentVersion;
    await options.notify({
      source: "watcher",
      datasets: ["all"],
      actor: "management-db-watcher",
      dataVersion: currentVersion,
    });
  };
}
