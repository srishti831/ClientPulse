export const USER_ROLES = ["admin", "manager", "sales"];

export const PERMISSIONS = Object.freeze({
  TEAM_MANAGE: "team:manage",
  TEAMS_READ: "teams:read",
  TEAMS_CREATE: "teams:create",
  TEAMS_UPDATE: "teams:update",
  TEAMS_DELETE: "teams:delete",
  TEAMS_MEMBERS_MANAGE: "teams:membersManage",
  RECORD_ASSIGN: "records:assign",
  CLIENTS_READ: "clients:read",
  CLIENTS_WRITE: "clients:write",
  CLIENTS_DELETE: "clients:delete",
  CLIENTS_IMPORT_EXPORT: "clients:importExport",
  CONTACTS_READ: "contacts:read",
  CONTACTS_WRITE: "contacts:write",
  CONTACTS_DELETE: "contacts:delete",
  DEALS_READ: "deals:read",
  DEALS_WRITE: "deals:write",
  DEALS_DELETE: "deals:delete",
  FOLLOW_UPS_READ: "followUps:read",
  FOLLOW_UPS_WRITE: "followUps:write",
  FOLLOW_UPS_DELETE: "followUps:delete",
  CONTRACTS_READ: "contracts:read",
  CONTRACTS_WRITE: "contracts:write",
  CONTRACTS_DELETE: "contracts:delete",
  DASHBOARD_READ: "dashboard:read",
  ACTIVITIES_READ: "activities:read",
});

const ADMIN_PERMISSIONS = Object.values(PERMISSIONS);

const MANAGER_PERMISSIONS = ADMIN_PERMISSIONS.filter(
  (permission) => ![
    PERMISSIONS.TEAM_MANAGE,
    PERMISSIONS.TEAMS_CREATE,
    PERMISSIONS.TEAMS_UPDATE,
    PERMISSIONS.TEAMS_DELETE,
    PERMISSIONS.TEAMS_MEMBERS_MANAGE,
  ].includes(permission),
);

const SALES_PERMISSIONS = [
  PERMISSIONS.CLIENTS_READ,
  PERMISSIONS.CLIENTS_WRITE,
  PERMISSIONS.CONTACTS_READ,
  PERMISSIONS.CONTACTS_WRITE,
  PERMISSIONS.DEALS_READ,
  PERMISSIONS.DEALS_WRITE,
  PERMISSIONS.FOLLOW_UPS_READ,
  PERMISSIONS.FOLLOW_UPS_WRITE,
  PERMISSIONS.CONTRACTS_READ,
  PERMISSIONS.DASHBOARD_READ,
  PERMISSIONS.ACTIVITIES_READ,
  PERMISSIONS.TEAMS_READ,
];

const ROLE_PERMISSIONS = Object.freeze({
  admin: new Set(ADMIN_PERMISSIONS),
  manager: new Set(MANAGER_PERMISSIONS),
  sales: new Set(SALES_PERMISSIONS),
});

export function hasPermission(role, permission) {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}
