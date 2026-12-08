import enCommon from "@/locales/en/common.json";
import enContainers from "@/locales/en/containers.json";
import enBarcodes from "@/locales/en/barcodes.json";
import enLabels from "@/locales/en/labels.json";

const catalogs = {
  common: enCommon,
  containers: enContainers,
  barcodes: enBarcodes,
  labels: enLabels,
} as const;

function lookup(key: string): string | undefined {
  const [ns, ...parts] = key.split(".");
  let node: unknown = catalogs[ns as keyof typeof catalogs];
  for (const part of parts) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

function interpolate(template: string, values?: Record<string, unknown>) {
  if (!values) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    values[name] == null ? `{{${name}}}` : String(values[name]),
  );
}

export function useTranslation() {
  return {
    t: (key: string, values?: Record<string, unknown>) =>
      interpolate(lookup(key) ?? key, values),
  };
}
