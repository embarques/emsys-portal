import axios from "axios";

import type { TranslateFn } from "@/lib/feedback/messages";

/** Maps role create/update conflict codes from EMSYS API to localized copy. */
export function formatRoleMutationConflict(
  error: unknown,
  t: TranslateFn,
): string | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 409) {
    return null;
  }

  const data = error.response.data;
  const code =
    data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string"
      ? String((data as { message: string }).message).trim()
      : "";

  switch (code) {
    case "DUPLICATE_ROLE_NAME":
      return t("roles.errors.duplicateName");
    case "DUPLICATE_ROLE_PERMISSIONS":
      return t("roles.errors.duplicatePermissions");
    default:
      return null;
  }
}
