import type { Permission } from "@/lib/auth/types/permission";

export const CHANGE_REQUEST_EDIT_DIRECTLY: Permission = {
  name: "canEditDirectly",
  resourceType: "change_request",
};

export const CHANGE_REQUEST_APPROVE: Permission = {
  name: "canApproveChange",
  resourceType: "change_request",
};

/** Page/nav visibility: new grants plus legacy aliases. */
export const CHANGE_REQUEST_ACCESS_ANY: Permission[] = [
  CHANGE_REQUEST_APPROVE,
  CHANGE_REQUEST_EDIT_DIRECTLY,
  { name: "canViewChangeRequest", resourceType: "change_request" },
  { name: "canCreateChangeRequest", resourceType: "change_request" },
  { name: "canApproveChangeRequest", resourceType: "change_request" },
];

type PermissionChecker = (name: string, resourceType: string) => boolean;

export function canEditDirectly(hasPermission: PermissionChecker): boolean {
  return hasPermission(CHANGE_REQUEST_EDIT_DIRECTLY.name, CHANGE_REQUEST_EDIT_DIRECTLY.resourceType);
}

export function canApproveChange(hasPermission: PermissionChecker): boolean {
  return (
    hasPermission(CHANGE_REQUEST_APPROVE.name, CHANGE_REQUEST_APPROVE.resourceType) ||
    hasPermission("canApproveChangeRequest", "change_request")
  );
}

export function canAccessChangeRequests(hasPermission: PermissionChecker): boolean {
  return CHANGE_REQUEST_ACCESS_ANY.some((permission) =>
    hasPermission(permission.name, permission.resourceType),
  );
}

/** Submit / queue a change request (including corrections when the user can edit directly). */
export function canSubmitChangeRequest(hasPermission: PermissionChecker): boolean {
  return canAccessChangeRequests(hasPermission);
}
