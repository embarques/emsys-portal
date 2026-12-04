import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { axiosInstance } from "@/lib/api/axios";
import { unwrapApiData, type ApiSuccessEnvelope } from "@/lib/auth/utils/api-response";
import { isRollingStatPeriod } from "@/lib/stats/rolling-period";
import {
  DEFAULT_INSIGHTS_KPI_PERIOD,
  INSIGHTS_HISTOGRAM_RESOURCES,
  INSIGHTS_INVOICE_SENDER_PERIODS,
  type InsightsAverageValueKpi,
  type InsightsBucketCount,
  type InsightsCountKpi,
  type InsightsHistogram,
  type InsightsHistogramResource,
  type InsightsKpiPeriod,
  type InsightsKpis,
  type InsightsInvoiceSenderLeader,
  type InsightsInvoiceSenderPeriod,
  type InsightsInvoiceSenderPeriodResult,
  type InsightsInvoiceSenderResponse,
  type InsightsPendingAppointmentCityBucket,
  type InsightsPendingAppointmentsByCityResponse,
  type InsightsWindow,
} from "@/lib/insights/types";

/** Fail before endless proxy/upstream hangs keep dashboard cards on “…”. */
const INSIGHTS_KPI_TIMEOUT_MS = 20_000;

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeWindow(raw: unknown): InsightsWindow {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    start: asString(value.start),
    end: asString(value.end),
  };
}

function normalizeCountKpi(raw: unknown): InsightsCountKpi {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    count: asFiniteNumber(value.count),
    previousCount: asFiniteNumber(value.previousCount),
  };
}

function normalizeAverageValueKpi(raw: unknown): InsightsAverageValueKpi {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    average: asFiniteNumber(value.average),
    previousAverage: asFiniteNumber(value.previousAverage),
    containerCount: asFiniteNumber(value.containerCount),
    totalValue: asFiniteNumber(value.totalValue),
  };
}

function normalizePeriod(value: unknown): InsightsKpiPeriod {
  return typeof value === "string" && isRollingStatPeriod(value)
    ? value
    : DEFAULT_INSIGHTS_KPI_PERIOD;
}

function normalizeKpis(raw: unknown): InsightsKpis {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    period: normalizePeriod(value.period),
    timezone: asString(value.timezone),
    window: normalizeWindow(value.window),
    previousWindow: normalizeWindow(value.previousWindow),
    newAppointments: normalizeCountKpi(value.newAppointments),
    newInvoices: normalizeCountKpi(value.newInvoices),
    newCustomers: normalizeCountKpi(value.newCustomers),
    departedContainers: normalizeCountKpi(value.departedContainers),
    averageValuePerContainer: normalizeAverageValueKpi(value.averageValuePerContainer),
  };
}

function normalizeBucket(raw: unknown): InsightsBucketCount | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const bucket = asFiniteNumber(value.bucket, Number.NaN);
  const count = asFiniteNumber(value.count, Number.NaN);
  if (!Number.isFinite(bucket) || !Number.isFinite(count)) return null;
  return { bucket, count };
}

function normalizeBuckets(raw: unknown): InsightsBucketCount[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeBucket).filter((item): item is InsightsBucketCount => item != null);
}

function isHistogramResource(value: string): value is InsightsHistogramResource {
  return (INSIGHTS_HISTOGRAM_RESOURCES as readonly string[]).includes(value);
}

function normalizeHistogram(
  raw: unknown,
  fallbackResource: InsightsHistogramResource,
): InsightsHistogram {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const resourceRaw = asString(value.resource, fallbackResource);
  return {
    resource: isHistogramResource(resourceRaw) ? resourceRaw : fallbackResource,
    timezone: asString(value.timezone),
    createdByWeekday: normalizeBuckets(value.createdByWeekday),
    createdByMonth: normalizeBuckets(value.createdByMonth),
    scheduledByWeekday: normalizeBuckets(value.scheduledByWeekday),
    scheduledByMonth: normalizeBuckets(value.scheduledByMonth),
  };
}

function isInvoiceSenderPeriod(value: string): value is InsightsInvoiceSenderPeriod {
  return (INSIGHTS_INVOICE_SENDER_PERIODS as readonly string[]).includes(value);
}

function normalizeInvoiceSenderLeader(raw: unknown): InsightsInvoiceSenderLeader | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const senderName = asString(value.senderName).trim();
  const invoiceCount = asFiniteNumber(value.invoiceCount, Number.NaN);
  const invoiceTotalMinor = asFiniteNumber(value.invoiceTotalMinor, Number.NaN);
  if (!senderName || !Number.isFinite(invoiceCount) || !Number.isFinite(invoiceTotalMinor)) return null;
  return {
    senderId: asString(value.senderId),
    senderName,
    invoiceCount: Math.max(0, invoiceCount),
    invoiceTotalMinor: Math.max(0, Math.round(invoiceTotalMinor)),
  };
}

function normalizeInvoiceSenderPeriod(raw: unknown): InsightsInvoiceSenderPeriodResult | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const period = asString(value.period);
  if (!isInvoiceSenderPeriod(period)) return null;
  const windowStart = value.windowStart == null ? null : asString(value.windowStart) || null;
  return {
    period,
    windowStart,
    windowEnd: asString(value.windowEnd),
    mostInvoices: normalizeInvoiceSenderLeader(value.mostInvoices),
    highestValue: normalizeInvoiceSenderLeader(value.highestValue),
  };
}

function normalizeInvoiceSenderPeriods(raw: unknown): InsightsInvoiceSenderPeriodResult[] {
  if (!Array.isArray(raw)) return [];
  const byPeriod = new Map(
    raw
      .map(normalizeInvoiceSenderPeriod)
      .filter((item): item is InsightsInvoiceSenderPeriodResult => item != null)
      .map((item) => [item.period, item]),
  );
  return INSIGHTS_INVOICE_SENDER_PERIODS.map(
    (period) =>
      byPeriod.get(period) ?? {
        period,
        windowStart: null,
        windowEnd: "",
        mostInvoices: null,
        highestValue: null,
      },
  );
}

function normalizeInvoiceSenderInsights(raw: unknown): InsightsInvoiceSenderResponse {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    timezone: asString(value.timezone),
    currency: "USD",
    periods: normalizeInvoiceSenderPeriods(value.periods),
  };
}

function normalizePendingAppointmentCityBucket(
  raw: unknown,
): InsightsPendingAppointmentCityBucket | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const city = asString(value.city).trim();
  const count = asFiniteNumber(value.count, Number.NaN);
  if (!city || !Number.isFinite(count) || count <= 0) return null;
  return { city, count: Math.round(count) };
}

function normalizePendingAppointmentsByCity(
  raw: unknown,
): InsightsPendingAppointmentsByCityResponse {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const cities = Array.isArray(value.cities)
    ? value.cities
        .map(normalizePendingAppointmentCityBucket)
        .filter((item): item is InsightsPendingAppointmentCityBucket => item != null)
    : [];
  return {
    totalPending: Math.max(0, Math.round(asFiniteNumber(value.totalPending))),
    cities,
    unspecifiedCount: Math.max(0, Math.round(asFiniteNumber(value.unspecifiedCount))),
    otherCount: Math.max(0, Math.round(asFiniteNumber(value.otherCount))),
    limit: Math.max(0, Math.round(asFiniteNumber(value.limit))),
  };
}

export async function fetchInsightsKpis(period: InsightsKpiPeriod): Promise<InsightsKpis> {
  const query = new URLSearchParams({ period });
  const response = await axiosInstance.get<ApiSuccessEnvelope<unknown>>(
    `${API_ENDPOINTS.INSIGHTS_KPIS}?${query.toString()}`,
    {
      timeout: INSIGHTS_KPI_TIMEOUT_MS,
      // Dev proxy rewrites can hang/reset on slow KPI aggregates; call the API host directly.
      useDirectApi: true,
    },
  );
  return normalizeKpis(unwrapApiData(response.data));
}

export async function fetchInsightsHistogram(
  resource: InsightsHistogramResource,
): Promise<InsightsHistogram> {
  const response = await axiosInstance.get<ApiSuccessEnvelope<unknown>>(
    `${API_ENDPOINTS.INSIGHTS_HISTOGRAMS}/${resource}`,
    {
      timeout: INSIGHTS_KPI_TIMEOUT_MS,
      useDirectApi: true,
    },
  );
  return normalizeHistogram(unwrapApiData(response.data), resource);
}

export async function fetchInvoiceSenderInsights(): Promise<InsightsInvoiceSenderResponse> {
  const response = await axiosInstance.get<ApiSuccessEnvelope<unknown>>(
    API_ENDPOINTS.INSIGHTS_INVOICE_SENDERS,
    {
      timeout: INSIGHTS_KPI_TIMEOUT_MS,
      useDirectApi: true,
    },
  );
  return normalizeInvoiceSenderInsights(unwrapApiData(response.data));
}

export async function fetchPendingAppointmentsByCity(): Promise<InsightsPendingAppointmentsByCityResponse> {
  const response = await axiosInstance.get<ApiSuccessEnvelope<unknown>>(
    API_ENDPOINTS.INSIGHTS_PENDING_APPOINTMENTS_BY_CITY,
    {
      timeout: INSIGHTS_KPI_TIMEOUT_MS,
      useDirectApi: true,
    },
  );
  return normalizePendingAppointmentsByCity(unwrapApiData(response.data));
}
