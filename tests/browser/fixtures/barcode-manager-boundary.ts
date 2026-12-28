const firstInvoice = "aaaaaaaaaaaaaaaaaaaaaaaa";
const secondInvoice = "bbbbbbbbbbbbbbbbbbbbbbbb";
const invoiceNumbers = ["480101", "480102"];
const invoiceIds = [firstInvoice, secondInvoice];
const barcodeIds = ["cccccccccccccccccccccccc", "dddddddddddddddddddddddd"];
const labelNumbers = ["NY-101", "NY-102"];
const states = [
  { id: 1, name: "ALM-NY" },
  { id: 5, name: "DEV-RD" },
];

type FixtureFilter = { field?: string; value?: string[]; filters?: FixtureFilter[] };
export const calls: { method: string; url: string; body?: unknown }[] = [];
Object.assign(window, { barcodeManagerCalls: calls });

export function useAuth() {
  const viewOnly = new URLSearchParams(window.location.search).has("viewOnly");
  const hasPermission = (name: string) => !viewOnly || ["canViewInvoice", "canViewLabels"].includes(name);
  return {
    isAuthenticated: true,
    companyId: "fixture",
    permissionsLoading: false,
    roleId: 1,
    user: { uid: "fixture-user" },
    permissions: [],
    hasPermission,
    hasAllPermissions: (required: { name: string }[]) => required.every(({ name }) => hasPermission(name)),
    hasAnyPermission: (required: { name: string }[]) => required.some(({ name }) => hasPermission(name)),
  };
}

export const useRouter = () => ({ push() {}, replace() {}, back() {} });
export const usePathname = () => "/barcodes";
export const useSearchParams = () => new URLSearchParams(window.location.search);
export const useParams = () => ({});

const translateKey = (key: string, values?: Record<string, string | number>) =>
  values ? `${key} ${Object.values(values).join(" ")}` : key;
export const useTranslation = () => ({ t: translateKey });
export const translate = (_language: string, key: string) => key;

export function useWorkspaceTabs() {
  return { openTab() {}, openFormTab() {}, isDesktopTabs: false };
}

export const apiClient = {
  async get(url: string) {
    calls.push({ method: "GET", url });
    if (url === "/barcodes/status-options") {
      return { success: true, data: states };
    }
    return { success: true, data: [], total: 0, page: 1 };
  },
  async post(url: string, body: { filters?: FixtureFilter[] }) {
    calls.push({ method: "POST", url, body });
    if (!url.startsWith("/invoices/search?")) return { success: true, data: [] };
    const filters = body.filters?.flatMap((filter) => filter.filters ?? [filter]) ?? [];
    const data = invoiceIds.flatMap((id, index) => {
      if (filters.some((filter) => filter.field === "id" && !filter.value?.includes(id))) return [];
      if (filters.some((filter) => filter.field === "number" && Array.isArray(filter.value) && !filter.value.includes(invoiceNumbers[index]))) return [];
      return [{
        id, number: invoiceNumbers[index], date: "2026-12-15", paidStatus: "OPEN",
        container: { id: 8, name: "Container 8" }, dailyRoute: { id: firstInvoice, name: "Pickup North" },
        invoiceDetails: [{
          id, name: `Merchandise ${index + 1}`, quantity: 1, labels: 1,
          barcodes: [{ id: 1, barcodeId: barcodeIds[index], number: labelNumbers[index], status: states[index] }],
        }],
      }];
    });
    return { success: true, data, total: data.length, page: 1 };
  },
  async put(url: string, body: { number: string; barcodeId: string; status: { id: number; name: string } }) {
    calls.push({ method: "PUT", url, body });
    const index = labelNumbers.indexOf(body.number);
    states[index] = body.status;
    return { success: true, data: { ...body, invoice: { id: invoiceIds[index] } } };
  },
};
