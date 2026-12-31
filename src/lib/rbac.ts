export type Permission =
  | "workers:read"
  | "workers:write"
  | "jobs:read"
  | "jobs:write"
  | "dispatcher:read"
  | "dispatcher:write"
  | "monitoring:read"
  | "storage:read"
  | "storage:write"
  | "providers:read"
  | "providers:write"
  | "settings:read"
  | "settings:write"
  | "apikeys:manage"
  | "users:manage"
  | "audit:read";

export const ALL_PERMISSIONS: Permission[] = [
  "workers:read",
  "workers:write",
  "jobs:read",
  "jobs:write",
  "dispatcher:read",
  "dispatcher:write",
  "monitoring:read",
  "storage:read",
  "storage:write",
  "providers:read",
  "providers:write",
  "settings:read",
  "settings:write",
  "apikeys:manage",
  "users:manage",
  "audit:read",
];

const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  admin: ALL_PERMISSIONS,
  operator: [
    "workers:read",
    "workers:write",
    "jobs:read",
    "jobs:write",
    "dispatcher:read",
    "dispatcher:write",
    "monitoring:read",
    "storage:read",
    "storage:write",
    "providers:read",
    "providers:write",
  ],
  viewer: ["workers:read", "jobs:read", "dispatcher:read", "monitoring:read", "storage:read", "providers:read"],
};

export type Principal = {
  kind: "user" | "api_key";
  id: string;
  name: string;
  role: string;
  permissions: Permission[];
};

export function permissionsForRole(role: string): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function permissionsForScopes(scopes: string[]): Permission[] {
  if (scopes.includes("*")) return ALL_PERMISSIONS;
  return ALL_PERMISSIONS.filter((permission) => scopes.includes(permission));
}

export function can(principal: Pick<Principal, "permissions">, permission: Permission): boolean {
  return principal.permissions.includes(permission);
}
