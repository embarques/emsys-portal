import enInvoices from "@/locales/en/invoices.json";
import esInvoices from "@/locales/es/invoices.json";
import enCommon from "@/locales/en/common.json";
import esCommon from "@/locales/es/common.json";
import enAccounting from "@/locales/en/accounting.json";
import esAccounting from "@/locales/es/accounting.json";
import type { TranslateFn } from "@/lib/feedback/messages";

export const translateCurrent: TranslateFn = (key, params = {}) => {
  const spanish = window.invoicePaymentSummaryFixture.locale === "es";
  const catalogs = {
    invoices: spanish ? esInvoices : enInvoices,
    common: spanish ? esCommon : enCommon,
    accounting: spanish ? esAccounting : enAccounting,
  };
  const text = key.split(".").reduce<unknown>((value, part) => value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined, catalogs);
  return String(text ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? name));
};
export function useTranslation() { return { t: translateCurrent, locale: window.invoicePaymentSummaryFixture.locale }; }
