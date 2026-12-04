import type { ChangeResource } from "../api";

export type ChangeRequestAction = "UPDATE" | "VOID";

/** Deep-link into Change requests with an optional preselected action (e.g. VOID). */
export function changeRequestHref(
  resourceType: ChangeResource,
  resourceId: string,
  action?: ChangeRequestAction,
): string {
  const params = new URLSearchParams({ resourceType, resourceId });
  if (action) params.set("action", action);
  return `/change-requests?${params}`;
}
