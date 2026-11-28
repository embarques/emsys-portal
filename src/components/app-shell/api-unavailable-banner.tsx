"use client";

import { AlertCircle, WifiOff } from "lucide-react";

import { useBrowserOnline } from "@/hooks/use-browser-online";
import {
  useApiConnectivityMessage,
  useApiHealth,
} from "@/lib/api/hooks/use-api-health";
import { useTranslation } from "@/lib/i18n";

export function ApiUnavailableBanner() {
  const { t } = useTranslation();
  const isOnline = useBrowserOnline();
  const { isError, error, isPending } = useApiHealth({ enabled: isOnline });
  const apiMessage = useApiConnectivityMessage(isError ? error : null);

  if (!isOnline) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive dark:text-red-200"
      >
        <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>
          <strong>{t("shell.network.offline")}</strong> {t("shell.network.offlineDetail")}
        </p>
      </div>
    );
  }

  if (isPending || !apiMessage) {
    return null;
  }

  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive dark:text-red-200"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>
        <strong>{t("shell.api.unavailable")}</strong> {apiMessage}
      </p>
    </div>
  );
}
