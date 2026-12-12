import { managementDb } from "../db";
import { gatherAnalyticsSnapshotFromDb } from "./snapshotCore";
export { gatherAnalyticsSnapshotFromDb } from "./snapshotCore";

export function gatherAnalyticsSnapshot() {
  return gatherAnalyticsSnapshotFromDb(managementDb());
}
