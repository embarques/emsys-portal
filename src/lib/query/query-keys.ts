import type {
  ActiveRouteListParams,
  RouteType,
} from "@/lib/pickup-delivery-routes/types";
import type { BranchListParams, BranchSearchFilter } from "@/lib/branches/types";
import type { BarcodeListParams, BarcodeSearchFilter } from "@/lib/barcodes/types";
import type { ContainerListParams, ContainerSearchFilter } from "@/lib/containers/types";
import type { InvoiceListParams, InvoiceSearchFilter } from "@/lib/invoices/types";
import type { ItemListParams, ItemSearchFilter } from "@/lib/items/types";
import type { VehicleListParams, VehicleSearchFilter } from "@/lib/vehicles/types";
import type { RouteListParams, RouteSearchFilter } from "@/lib/route-manager/types";
import type { CustomerListParams, CustomerSearchFilter } from "@/lib/customers/types";
import type { MemoPadListParams, MemoPadSearchFilter } from "@/lib/memo-pads/types";
import type { EmployeeListParams, EmployeeSearchFilter } from "@/lib/employees/types";
import type { CheckListParams } from "@/lib/accounting/checks/types";
import type { ClearablePaymentListParams } from "@/lib/accounting/clearable-payments/types";
import type { LoanListParams } from "@/lib/accounting/loans/types";
import type { OrderListParams, OrderSearchFilter } from "@/lib/orders/types";
import type { RoleListParams, RoleSearchFilter } from "@/lib/roles/types";
import type { InventoryListParams } from "@/lib/inventory/types/list";
import type { CatalogPageParams } from "@/lib/api/fetch-catalog-page";
import type { UserActivityListParams } from "@/lib/user-activities/types";
import type { UserListParams, UserSearchField, UserSearchFilter, UserSearchOperator } from "@/lib/users/types";

type UserSearchQueryOptions = Pick<UserListParams, "branch" | "active" | "roleId">;

export const queryKeys = {
  routeBusinessDate: {
    detail: (scope: { companyId: string | null; actorId: string; roleId: number | string | null; permissions: string[]; authenticated: boolean; branchId: number | null }) => ["route-business-date", scope] as const,
  },
  sessionVersion: {
    all: ["session-version"] as const,
    detail: (companyId: string | null) => ["session-version", companyId] as const,
  },
  employeeTitles: {
    all: ["employee-titles"] as const,
    list: () => ["employee-titles", "list"] as const,
    detail: (id: number) => ["employee-titles", "detail", id] as const,
    page: (params: CatalogPageParams) => ["employee-titles", "page", params] as const,
  },
  employeeDepartments: {
    all: ["employee-departments"] as const,
    list: () => ["employee-departments", "list"] as const,
    detail: (id: number) => ["employee-departments", "detail", id] as const,
    page: (params: CatalogPageParams) => ["employee-departments", "page", params] as const,
  },
  complaints: {
    all: ["complaints"] as const,
    pages: () => ["complaints", "page"] as const,
    page: (companyId: string | null, scope: "unresolved" | "all", params: CatalogPageParams) =>
      ["complaints", "page", companyId, scope, params] as const,
    detail: (companyId: string | null, id: string) => ["complaints", "detail", companyId, id] as const,
    categories: (companyId: string | null) => ["complaints", "categories", companyId] as const,
    unresolvedCounts: () => ["complaints", "unresolved-count"] as const,
    unresolvedCount: (companyId: string | null) => ["complaints", "unresolved-count", companyId] as const,
    notifications: (companyId: string | null, actorId: string) => ["complaints", "notifications", companyId, actorId] as const,
    insights: (companyId: string | null, from: string, to: string) => ["complaints", "insights", companyId, from, to] as const,
  },
  invoicePolicies: {
    all: ["invoice-policies"] as const,
    list: () => ["invoice-policies", "list"] as const,
    active: () => ["invoice-policies", "active"] as const,
    detail: (id: number) => ["invoice-policies", "detail", id] as const,
    page: (params: CatalogPageParams) => ["invoice-policies", "page", params] as const,
  },
  deliveries: {
    all: ["deliveries"] as const,
    assigned: () => ["deliveries", "assigned"] as const,
    assignedPage: (companyId: string | null, actorId: string, params: CatalogPageParams) =>
      ["deliveries", "assigned", companyId, actorId, params] as const,
    group: (companyId: string | null, actorId: string, invoiceId: string, routeId: string) =>
      ["deliveries", "group", companyId, actorId, invoiceId, routeId] as const,
    routeRate: (companyId: string | null, routeId: string) =>
      ["deliveries", "route-rate", companyId, routeId] as const,
  },
  predefinedRoutes: {
    all: ["predefined-routes"] as const,
    page: (params: CatalogPageParams) => ["predefined-routes", "page", params] as const,
    options: () => ["predefined-routes", "options"] as const,
  },
  api: {
    health: () => ["api", "health"] as const,
  },
  dashboard: {
    all: ["dashboard"] as const,
  },
  insights: {
    all: ["insights"] as const,
    kpis: (period: string) => [...queryKeys.insights.all, "kpis", period] as const,
    histogram: (resource: "appointments" | "clients" | "invoices") =>
      [...queryKeys.insights.all, "histogram", resource] as const,
    invoiceSenders: (companyId: string | null) =>
      [...queryKeys.insights.all, "invoice-senders", companyId] as const,
    pendingAppointmentsByCity: (companyId: string | null) =>
      [...queryKeys.insights.all, "pending-appointments-by-city", companyId] as const,
  },
  reports: {
    all: ["reports"] as const,
    definitions: () => [...queryKeys.reports.all, "definitions"] as const,
    deliveries: (limit: number) => [...queryKeys.reports.all, "deliveries", limit] as const,
  },
  permissions: {
    all: ["permissions"] as const,
    user: () => [...queryKeys.permissions.all, "user"] as const,
    catalog: () => [...queryKeys.permissions.all, "catalog"] as const,
  },
  roles: {
    all: ["roles"] as const,
    lists: () => [...queryKeys.roles.all, "list"] as const,
    list: (params: RoleListParams) => [...queryKeys.roles.lists(), params] as const,
    search: (search: RoleSearchFilter | undefined, limit: number) =>
      [...queryKeys.roles.all, "search", search, limit] as const,
    stats: (scope: "all" | "kpis") => [...queryKeys.roles.all, "stats", scope] as const,
    detail: (roleId: string) => [...queryKeys.roles.all, "detail", roleId] as const,
  },
  employees: {
    all: ["employees"] as const,
    lists: () => [...queryKeys.employees.all, "list"] as const,
    list: (params: EmployeeListParams) => [...queryKeys.employees.lists(), params] as const,
    search: (
      search: EmployeeSearchFilter | undefined,
      limit: number,
      options: { branch?: string } = {},
    ) => [...queryKeys.employees.all, "search", search, limit, options] as const,
    stats: (scope: "all" | "active" | "inactive" | `branch:${string}`) =>
      [...queryKeys.employees.all, "stats", scope] as const,
    detail: (employeeId: string) => [...queryKeys.employees.all, "detail", employeeId] as const,
  },
  vehicles: {
    all: ["vehicles"] as const,
    lists: () => [...queryKeys.vehicles.all, "list"] as const,
    list: (params: VehicleListParams) => [...queryKeys.vehicles.lists(), params] as const,
    search: (
      search: VehicleSearchFilter | undefined,
      limit: number,
      options: { branchCode?: string } = {},
    ) => [...queryKeys.vehicles.all, "search", search, limit, options] as const,
    stats: (scope: "all" | "kpis" | `branch:${string}`) =>
      [...queryKeys.vehicles.all, "stats", scope] as const,
    detail: (vehicleId: string) => [...queryKeys.vehicles.all, "detail", vehicleId] as const,
  },
  routes: {
    all: ["routes"] as const,
    lists: () => [...queryKeys.routes.all, "list"] as const,
    list: (params: RouteListParams) => [...queryKeys.routes.lists(), params] as const,
    search: (search: RouteSearchFilter | undefined, limit: number) =>
      [...queryKeys.routes.all, "search", search, limit] as const,
    stats: (scope: "all" | "kpis", date?: string) =>
      [...queryKeys.routes.all, "stats", scope, ...(date ? [date] : [])] as const,
    detail: (routeId: string) =>
      [...queryKeys.routes.all, "detail", routeId] as const,
    byDate: (date: string) => [...queryKeys.routes.all, "by-date", date] as const,
  },
  pickupRouteSchedules: {
    all: ["pickup-routes"] as const,
    lists: () => [...queryKeys.pickupRouteSchedules.all, "list"] as const,
    list: (params: ActiveRouteListParams) =>
      [...queryKeys.pickupRouteSchedules.lists(), params] as const,
    detail: (date: string) =>
      [...queryKeys.pickupRouteSchedules.all, "detail", date] as const,
    byId: (recordId: string) =>
      [...queryKeys.pickupRouteSchedules.all, "by-id", recordId] as const,
    byEmployeesAndDate: (employeeSetKey: string, date: string, vehicleId?: string) =>
      [
        ...queryKeys.pickupRouteSchedules.all,
        "by-employees-date",
        employeeSetKey,
        date,
        vehicleId?.trim() || "none",
      ] as const,
  },
  dailyRouteSchedules: {
    all: ["daily-routes"] as const,
    lists: () => [...queryKeys.dailyRouteSchedules.all, "list"] as const,
    list: (params: ActiveRouteListParams) =>
      [...queryKeys.dailyRouteSchedules.lists(), params] as const,
    detail: (date: string) =>
      [...queryKeys.dailyRouteSchedules.all, "detail", date] as const,
    byId: (recordId: string) =>
      [...queryKeys.dailyRouteSchedules.all, "by-id", recordId] as const,
  },
  deliveryRouteSchedules: {
    all: ["delivery-routes"] as const,
    lists: () => [...queryKeys.deliveryRouteSchedules.all, "list"] as const,
    list: (params: ActiveRouteListParams) =>
      [...queryKeys.deliveryRouteSchedules.lists(), params] as const,
    detail: (date: string, containerId?: number) =>
      [
        ...queryKeys.deliveryRouteSchedules.all,
        "detail",
        date,
        containerId ?? "none",
      ] as const,
    byId: (recordId: string) =>
      [...queryKeys.deliveryRouteSchedules.all, "by-id", recordId] as const,
    byEmployeesAndDate: (employeeSetKey: string, date: string, containerId?: number) =>
      [
        ...queryKeys.deliveryRouteSchedules.all,
        "by-employees-date",
        employeeSetKey,
        date,
        containerId ?? "none",
      ] as const,
  },
  barcodes: {
    all: ["barcodes"] as const,
    lists: () => [...queryKeys.barcodes.all, "list"] as const,
    list: (params: BarcodeListParams) => [...queryKeys.barcodes.lists(), params] as const,
    search: (search: BarcodeSearchFilter | undefined, limit: number) =>
      [...queryKeys.barcodes.all, "search", search, limit] as const,
    stats: (scope: "all" | "kpis") => [...queryKeys.barcodes.all, "stats", scope] as const,
    detail: (barcodeId: number) => [...queryKeys.barcodes.all, "detail", barcodeId] as const,
    statusOptions: () => [...queryKeys.barcodes.all, "status-options"] as const,
  },
  barcodeStatuses: {
    all: ["barcode-statuses"] as const,
    list: () => [...queryKeys.barcodeStatuses.all, "list"] as const,
    detail: (id: number) => [...queryKeys.barcodeStatuses.all, "detail", id] as const,
    page: (params: CatalogPageParams) => [...queryKeys.barcodeStatuses.all, "page", params] as const,
  },
  containers: {
    all: ["containers"] as const,
    lists: () => [...queryKeys.containers.all, "list"] as const,
    list: (params: ContainerListParams) => [...queryKeys.containers.lists(), params] as const,
    search: (search: ContainerSearchFilter | undefined, limit: number) =>
      [...queryKeys.containers.all, "search", search, limit] as const,
    stats: (scope: "all" | "kpis" | "departed" | "average-value", period?: string) =>
      period
        ? ([...queryKeys.containers.all, "stats", scope, period] as const)
        : ([...queryKeys.containers.all, "stats", scope] as const),
    detail: (containerId: number) => [...queryKeys.containers.all, "detail", containerId] as const,
  },
  invoices: {
    signatureOptionsPrefix: (companyId: string | null) => ["invoices", "signature-options", companyId] as const,
    signatureOptions: (companyId: string | null, actorId: string, invoiceIds: string[]) => ["invoices", "signature-options", companyId, actorId, invoiceIds] as const,
    all: ["invoices"] as const,
    lists: () => [...queryKeys.invoices.all, "list"] as const,
    list: (params: InvoiceListParams) => [...queryKeys.invoices.lists(), params] as const,
    search: (search: InvoiceSearchFilter | undefined, limit: number) =>
      [...queryKeys.invoices.all, "search", search, limit] as const,
    stats: (
      scope: "outstanding" | "outstanding-balance" | "new" | "new-previous",
      period?: string,
    ) =>
      period
        ? ([...queryKeys.invoices.all, "stats", scope, period] as const)
        : ([...queryKeys.invoices.all, "stats", scope] as const),
    detail: (invoiceId: string) => [...queryKeys.invoices.all, "detail", invoiceId] as const,
    journals: (invoiceId: string, invoiceNumber?: string) =>
      [...queryKeys.invoices.all, "journals", invoiceId, invoiceNumber ?? ""] as const,
    assignedContext: (companyId: string | null, actorId: string, date: string) =>
      [...queryKeys.invoices.all, "assigned-context", companyId, actorId, date] as const,
  },
  accounting: {
 financialActivity:(company:string,filters:unknown,page:number)=>["accounting","financial-activity",company,filters,page] as const,
 financialHistory:(company:string,id:string)=>["accounting","financial-history",company,id] as const,
    all: ["accounting"] as const,
    incomeStatement: (branchCode: string, date: string) =>
      [...queryKeys.accounting.all, "income-statement", branchCode, date] as const,
    openIncomeStatements: (branchId: number, page: number) =>
      [...queryKeys.accounting.all, "open-income-statements", branchId, page] as const,
    incomeStatementById: (id: number) =>
      [...queryKeys.accounting.all, "income-statement-by-id", id] as const,
    summaryTotals: (incomeStatementId: number) =>
      [...queryKeys.accounting.all, "income-statement-summary-total", incomeStatementId] as const,
    journals: (params: unknown) => [...queryKeys.accounting.all, "journals", params] as const,
    loans: (params: LoanListParams) => [...queryKeys.accounting.all, "loans", params] as const,
    loan: (id: string) => [...queryKeys.accounting.all, "loan", id] as const,
    checks: (params: CheckListParams) => [...queryKeys.accounting.all, "checks", params] as const,
    check: (id: string) => [...queryKeys.accounting.all, "check", id] as const,
    checksOutstanding: () => [...queryKeys.accounting.all, "checks-outstanding"] as const,
    clearablePayments: (segment: string, params: ClearablePaymentListParams) =>
      [...queryKeys.accounting.all, segment, params] as const,
    clearablePaymentsOutstanding: (segment: string) =>
      [...queryKeys.accounting.all, `${segment}-outstanding`] as const,
    loanTransactions: (id: string) =>
      [...queryKeys.accounting.all, "loan-transactions", id] as const,
    invoiceRegistration: (invoiceNumber: string) =>
      [...queryKeys.accounting.all, "invoice-registration", invoiceNumber] as const,
    journalById: (id: string) => [...queryKeys.accounting.all, "journal", id] as const,
    accounts: (params: unknown) => [...queryKeys.accounting.all, "accounts", params] as const,
    paymentMethods: () => [...queryKeys.accounting.all, "payment-methods"] as const,
  },
  branches: {
    all: ["branches"] as const,
    lists: () => [...queryKeys.branches.all, "list"] as const,
    list: (params: BranchListParams) => [...queryKeys.branches.lists(), params] as const,
    search: (search: BranchSearchFilter | undefined, limit: number) =>
      [...queryKeys.branches.all, "search", search, limit] as const,
    stats: (scope: "all") => [...queryKeys.branches.all, "stats", scope] as const,
    detail: (branchId: number) => [...queryKeys.branches.all, "detail", branchId] as const,
  },
  orders: {
    all: ["orders"] as const,
    lists: () => [...queryKeys.orders.all, "list"] as const,
    list: (params: OrderListParams) => [...queryKeys.orders.lists(), params] as const,
    search: (search: OrderSearchFilter | undefined, limit: number) =>
      [...queryKeys.orders.all, "search", search, limit] as const,
    history: (senderId: string, limit: number) =>
      [...queryKeys.orders.all, "history", senderId, limit] as const,
    byRoute: (routeId: string, page: number, limit: number) =>
      [...queryKeys.orders.all, "by-route", routeId, page, limit] as const,
    stats: (
      scope:
        | "pending"
        | "pending-pickups"
        | "pending-takes"
        | "pending-estimates"
        | "pending-payments"
        | "new"
        | "new-previous",
      period?: string,
    ) =>
      period
        ? ([...queryKeys.orders.all, "stats", scope, period] as const)
        : ([...queryKeys.orders.all, "stats", scope] as const),
    detail: (orderId: string) => [...queryKeys.orders.all, "detail", orderId] as const,
  },
  items: {
    all: ["items"] as const,
    lists: () => [...queryKeys.items.all, "list"] as const,
    list: (params: ItemListParams) => [...queryKeys.items.lists(), params] as const,
    search: (search: ItemSearchFilter | undefined, limit: number) =>
      [...queryKeys.items.all, "search", search, limit] as const,
    stats: (scope: "all" | "kpis") => [...queryKeys.items.all, "stats", scope] as const,
    detail: (itemId: string) => [...queryKeys.items.all, "detail", itemId] as const,
  },
  customers: {
    all: ["customers"] as const,
    lists: () => [...queryKeys.customers.all, "list"] as const,
    list: (params: CustomerListParams) => [...queryKeys.customers.lists(), params] as const,
    search: (
      search: CustomerSearchFilter | undefined,
      limit: number,
      scope: { customerType?: number | "all"; orFields?: readonly string[] } = {},
    ) => [...queryKeys.customers.all, "search", search, limit, scope] as const,
    stats: (
      scope: "all" | "active" | "inactive" | "senders" | "receivers" | "new" | "new-previous",
      period?: string,
    ) =>
      period
        ? ([...queryKeys.customers.all, "stats", scope, period] as const)
        : ([...queryKeys.customers.all, "stats", scope] as const),
    detail: (customerId: string) => [...queryKeys.customers.all, "detail", customerId] as const,
    autocomplete: (query: string, customerType: "sender" | "receiver", limit: number) =>
      [...queryKeys.customers.all, "autocomplete", query, customerType, limit] as const,
  },
  users: {
    all: ["users"] as const,
    lists: () => [...queryKeys.users.all, "list"] as const,
    list: (params: UserListParams) => [...queryKeys.users.lists(), params] as const,
    search: (
      search: UserSearchFilter | undefined,
      limit: number,
      options: UserSearchQueryOptions = {},
    ) => [...queryKeys.users.all, "search", search, limit, options] as const,
    autocomplete: (
      query: string,
      field: UserSearchField,
      operator: UserSearchOperator,
      options: UserSearchQueryOptions = {},
    ) => [...queryKeys.users.all, "autocomplete", query, field, operator, options] as const,
    stats: (scope: "all" | "active" | "admin", roleId?: number) =>
      [...queryKeys.users.all, "stats", scope, roleId] as const,
    detail: (userId: string) => [...queryKeys.users.all, "detail", userId] as const,
    current: () => [...queryKeys.users.all, "current"] as const,
  },
  userActivities: {
    all: ["user-activities"] as const,
    lists: () => [...queryKeys.userActivities.all, "list"] as const,
    list: (params: UserActivityListParams) => [...queryKeys.userActivities.lists(), params] as const,
  },
  filterPresets: {
    all: ["filter-presets"] as const,
    lists: () => [...queryKeys.filterPresets.all, "list"] as const,
    list: (scope: string) => [...queryKeys.filterPresets.lists(), scope] as const,
    detail: (presetId: string) => [...queryKeys.filterPresets.all, "detail", presetId] as const,
  },
  memoPads: {
    all: ["memo-pads"] as const,
    lists: () => [...queryKeys.memoPads.all, "list"] as const,
    list: (params: MemoPadListParams) => [...queryKeys.memoPads.lists(), params] as const,
    search: (search: MemoPadSearchFilter | undefined, limit: number) =>
      [...queryKeys.memoPads.all, "search", search, limit] as const,
    detail: (memoPadId: string) => [...queryKeys.memoPads.all, "detail", memoPadId] as const,
  },
  inventory: {
    all: ["inventory"] as const,
    snapshot: () => [...queryKeys.inventory.all, "snapshot"] as const,
    items: (params?: InventoryListParams) => [...queryKeys.inventory.all, "items", params ?? {}] as const,
    item: (itemId: string) => [...queryKeys.inventory.all, "item", itemId] as const,
    receipts: (params?: InventoryListParams) =>
      [...queryKeys.inventory.all, "receipts", params ?? {}] as const,
    dispatches: (params?: InventoryListParams) =>
      [...queryKeys.inventory.all, "dispatches", params ?? {}] as const,
    suppliers: (params?: InventoryListParams) =>
      [...queryKeys.inventory.all, "suppliers", params ?? {}] as const,
    stock: (params?: InventoryListParams) => [...queryKeys.inventory.all, "stock", params ?? {}] as const,
    holders: (params?: InventoryListParams) => [...queryKeys.inventory.all, "holders", params ?? {}] as const,
    holderStock: (holderId: string) => [...queryKeys.inventory.all, "holder-stock", holderId] as const,
    /** Paginated directory pages (distinct from the full-list keys used by pickers/KPIs). */
    directory: (resource: "items" | "receipts" | "dispatches" | "suppliers", params: InventoryListParams) =>
      [...queryKeys.inventory.all, "directory", resource, params] as const,
    routeCrews: () => [...queryKeys.inventory.all, "route-crews"] as const,
    pendingDispatches: (companyId: string, filters: unknown, page: number) =>
      [...queryKeys.inventory.all, "pending-dispatches", companyId, filters, page] as const,
    dispatchReconciliations: (companyId: string, dispatchId: string) =>
      [...queryKeys.inventory.all, "dispatch-reconciliations", companyId, dispatchId] as const,
  },
} as const;

export function getScheduledRouteQueryKeys(routeType?: RouteType) {
  if (routeType === "delivery") return queryKeys.deliveryRouteSchedules;
  if (routeType === "pickup") return queryKeys.pickupRouteSchedules;
  return queryKeys.dailyRouteSchedules;
}
