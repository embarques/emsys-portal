import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

import { logApiErrorDev, normalizeApiError, type ApiError } from "@/lib/api/api-error";
import { getAuthContextVersion, isAuthContextCurrent, resolveIdToken } from "@/lib/api/auth-transport";
import {
  getApiBaseUrl,
  getConfiguredApiBaseUrl,
  shouldHonorDirectApiRequest,
} from "@/lib/api/base-url";
import { store } from "@/lib/store/store";
import { setAuthTransport } from "@/lib/store/auth/auth-slice";

declare module "axios" {
  interface AxiosRequestConfig {
    /**
     * Opt out of attaching the `x-company-id` header for this request.
     * Used by user-scoped resources (e.g. filter presets) that are not
     * tenant-scoped on the server.
     */
    skipCompanyId?: boolean;
    /**
     * Bypass the development Next.js proxy and call the configured API URL
     * directly. Useful for long-running requests that can outlive proxy limits.
     */
    useDirectApi?: boolean;
    /** Keep successive requests in a batch on the session that started it. */
    _authContextVersion?: number;
  }
}

export const axiosInstance = axios.create({
  headers: {
    "Content-Type": "application/json",
  },
});

type RetriedAxiosRequestConfig = InternalAxiosRequestConfig & {
  _retriedAfterRefresh?: boolean;
};

function assertRequestContext(config: RetriedAxiosRequestConfig) {
  if (config._authContextVersion !== undefined && !isAuthContextCurrent(config._authContextVersion)) {
    throw new axios.CanceledError();
  }
}

axiosInstance.interceptors.request.use(async (config: RetriedAxiosRequestConfig) => {
  config._authContextVersion ??= getAuthContextVersion();
  assertRequestContext(config);
  config.baseURL =
    config.useDirectApi && shouldHonorDirectApiRequest()
      ? getConfiguredApiBaseUrl()
      : getApiBaseUrl();

  const idToken = await resolveIdToken(false);
  assertRequestContext(config);
  const { companyId } = store.getState().auth;

  config.headers.delete("authorization");
  config.headers.delete("x-company-id");
  if (idToken) {
    config.headers.set("authorization", `Bearer ${idToken}`);
  }

  if (companyId && !config.skipCompanyId) {
    config.headers.set("x-company-id", companyId);
  }

  if (process.env.NODE_ENV === "development" && config.method?.toLowerCase() === "post") {
    const url = String(config.url ?? "");
    if (url.includes("/search")) {
      console.debug("[EMSYS API search request]", {
        method: config.method?.toUpperCase(),
        url: `${config.baseURL ?? ""}${url}`,
        params: config.params,
        body: config.data,
      });
    }
  }

  return config;
});

axiosInstance.interceptors.response.use(
  (response) => {
    assertRequestContext(response.config as RetriedAxiosRequestConfig);
    return response;
  },
  async (error: AxiosError) => {
    logApiErrorDev(error);

    const config = error.config as RetriedAxiosRequestConfig | undefined;
    const status = error.response?.status;
    if (config) assertRequestContext(config);

    // Only retry expired sessions. A 403 is usually a real permission denial.
    if (!config || config._retriedAfterRefresh || status !== 401) {
      return Promise.reject(error);
    }

    const refreshedToken = await resolveIdToken(true);
    assertRequestContext(config);
    if (!refreshedToken) {
      return Promise.reject(error);
    }

    const { companyId, actorId } = store.getState().auth;
    dispatchFreshTransport(refreshedToken, companyId, actorId);

    config._retriedAfterRefresh = true;
    config.headers.set("authorization", `Bearer ${refreshedToken}`);
    return axiosInstance(config);
  },
);

function dispatchFreshTransport(idToken: string, companyId: string | null, actorId: string | null) {
  store.dispatch(
    setAuthTransport({
      idToken,
      companyId,
      actorId,
    }),
  );
}

export type { ApiError };
export { normalizeApiError };
