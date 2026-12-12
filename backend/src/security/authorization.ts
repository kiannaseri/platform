export type AppRole = "owner" | "admin" | "development";

export type Permission =
  | "dashboard:read"
  | "assistant:use"
  | "comments:write"
  | "data:read"
  | "data:write"
  | "data:rollback"
  | "audit:read"
  | "governance:write"
  | "agents:manage"
  | "users:manage"
  | "pnl:read";

const ROLE_PERMISSIONS: Readonly<Record<AppRole, readonly Permission[]>> = Object.freeze({
  owner: Object.freeze<Permission[]>([
    "dashboard:read",
    "assistant:use",
    "comments:write",
    "data:read",
    "data:write",
    "data:rollback",
    "audit:read",
    "governance:write",
    "agents:manage",
    "users:manage",
    "pnl:read",
  ]),
  admin: Object.freeze<Permission[]>([
    "dashboard:read", "assistant:use", "comments:write", "data:read", "data:write", "data:rollback", "audit:read",
  ]),
  development: Object.freeze<Permission[]>([
    "dashboard:read",
    "assistant:use",
    "comments:write",
    "data:read",
    "data:write",
    "data:rollback",
    "audit:read",
  ]),
});

export function permissionsForRole(role: AppRole): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(role: AppRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isAppRole(value: unknown): value is AppRole {
  return value === "owner" || value === "admin" || value === "development";
}
