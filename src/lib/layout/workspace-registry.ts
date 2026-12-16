import { ReservedInvoicesWorkspace } from "@/components/invoices/reserved-invoices-workspace";
import { PendingInventoryWorkspace } from "@/components/inventory/pending-inventory-workspace";
import { InventoryWorkflowWorkspace } from "@/lib/inventory/workflow/components/inventory-workflow-workspace";
import { EmployeeTitlesWorkspace } from "@/components/employee-titles/employee-titles-workspace";
import { EmployeeDepartmentsWorkspace } from "@/components/employee-departments/employee-departments-workspace";
import type { ComponentType } from "react";

import { AnalyticsWorkspace } from "@/components/insights/insights-workspaces";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";
import { DashboardWorkspace } from "@/components/dashboard/dashboard-workspace";
import { FinancialActivityWorkspace, PendingClearanceWorkspace } from "@/components/accounting/financial-activity-workspace";
import { DailyIncomeWorkspace } from "@/components/accounting/daily-income-workspace";
import { ChartOfAccountsWorkspace } from "@/components/accounting/chart-of-accounts-workspace";
import { ChecksWorkspace } from "@/components/accounting/checks-workspace";
import { CreditCardPaymentsWorkspace } from "@/components/accounting/credit-card-payments-workspace";
import { DepositsWorkspace } from "@/components/accounting/deposits-workspace";
import { LoansWorkspace } from "@/components/accounting/loans-workspace";
import { ZellePaymentsWorkspace } from "@/components/accounting/zelle-payments-workspace";
import { BranchesWorkspace } from "@/components/branches/branches-workspace";
import { ConfigurationWorkspace } from "@/components/configuration/configuration-workspace";
import { ContainersWorkspace } from "@/components/containers/containers-workspace";
import { CustomersWorkspace } from "@/components/customers/customers-workspace";
import { EmployeesWorkspace } from "@/components/employees/employees-workspace";
import { InventoryItemsWorkspace } from "@/components/inventory/inventory-items-workspace";
import { InventoryReceiptsWorkspace } from "@/components/inventory/inventory-receipts-workspace";
import { InventoryDispatchesWorkspace } from "@/components/inventory/inventory-dispatches-workspace";
import { InventorySuppliersWorkspace } from "@/components/inventory/inventory-suppliers-workspace";
import { InvoicesWorkspace } from "@/components/invoices/invoices-workspace";
import { ComplaintsWorkspace } from "@/components/complaints/complaints-workspace";
import { InvoicePoliciesWorkspace } from "@/components/invoice-policies/invoice-policies-workspace";
import { ItemsWorkspace } from "@/components/items/items-workspace";
import { PredefinedRoutesWorkspace } from "@/components/predefined-routes/predefined-routes-workspace";
import { BarcodesWorkspace } from "@/components/barcodes/barcodes-workspace";
import { BarcodeStatusesWorkspace } from "@/components/barcodes/barcode-statuses-workspace";
import { LabelUpdaterWorkspace } from "@/components/label-updater/label-updater-workspace";
import { OrdersWorkspace } from "@/components/orders/orders-workspace";
import { RouteAppointmentsMapWorkspace, RouteAppointmentsWorkspace } from "@/components/orders/route-appointments-workspace";
import { OrdersMapWorkspace } from "@/components/orders/orders-map-workspace";
import { RolesWorkspace } from "@/components/roles/roles-workspace";
import { RouteManagerWorkspace } from "@/components/route-manager/route-manager-workspace";
import { DailyRoutesWorkspace } from "@/components/pickup-delivery-routes/daily-routes-workspace";
import { DeliveriesWorkspace } from "@/components/deliveries/deliveries-workspace";
import { UserActivitiesWorkspace } from "@/components/user-activities/user-activities-workspace";
import { UsersWorkspace } from "@/components/users/users-workspace";
import { VehiclesWorkspace } from "@/components/vehicles/vehicles-workspace";
import { ChangeRequestsWorkspace } from "@/components/change-requests/change-requests-workspace";
import { accountingClearingNavigationItems, barcodeNavigationItems, employeeNavigationItems, invoiceNavigationItems, navigation, routeNavigationItems, topNavigationItems } from "@/config/navigation";
import { isComplaintsEnabled } from "@/lib/complaints/feature";
import { isInventoryEnabled } from "@/lib/inventory/feature";
import type { WorkspaceTab } from "@/lib/layout/workspace-tab-types";
import { findNavigationItemByHref, flattenAllNavigationItems } from "@/lib/navigation/nav-utils";
import { translate, type Locale } from "@/lib/i18n/catalog";

const inventoryWorkspaces: Record<string, ComponentType> = isInventoryEnabled()
  ? {
      "/inventory/workflow": InventoryWorkflowWorkspace,
      "/inventory/items": InventoryItemsWorkspace,
      "/inventory/receipts": InventoryReceiptsWorkspace,
      "/inventory/dispatches": InventoryDispatchesWorkspace,
      "/inventory/pending-transactions": PendingInventoryWorkspace,
      "/inventory/suppliers": InventorySuppliersWorkspace,
    }
  : {};

/** Maps dashboard routes to the client workspace component rendered inside a tab. */
export const workspaceRegistry: Record<string, ComponentType> = {
  "/route-appointments": RouteAppointmentsWorkspace,
  "/route-appointments/map": RouteAppointmentsMapWorkspace,
  ...inventoryWorkspaces,
  "/": DashboardWorkspace,
  "/customers": CustomersWorkspace,
  "/appointments": OrdersWorkspace,
  "/appointments/map": OrdersMapWorkspace,
  "/invoices": InvoicesWorkspace,
  "/invoices/reserved": ReservedInvoicesWorkspace,
  "/invoice-policies": InvoicePoliciesWorkspace,
  "/barcodes": BarcodesWorkspace,
  "/barcode-statuses": BarcodeStatusesWorkspace,
  "/label-updater": LabelUpdaterWorkspace,
  "/items": ItemsWorkspace,
  "/containers": ContainersWorkspace,
  ...(isComplaintsEnabled() ? { "/complaints": ComplaintsWorkspace } : {}),
  "/routes": RouteManagerWorkspace,
  "/daily-routes": DailyRoutesWorkspace,
  "/deliveries": DeliveriesWorkspace,
  "/predefined-routes": PredefinedRoutesWorkspace,
  "/pickup-routes": DailyRoutesWorkspace,
  "/appointment-routes": DailyRoutesWorkspace,
  "/delivery-routes": DailyRoutesWorkspace,
  "/vehicles": VehiclesWorkspace,
  "/change-requests": ChangeRequestsWorkspace,
  "/accounting/pending-financial-activity": FinancialActivityWorkspace,
  "/accounting/pending-clearance": PendingClearanceWorkspace,
  "/accounting/daily-income": DailyIncomeWorkspace,
  "/accounting/loans": LoansWorkspace,
  "/accounting/checks": ChecksWorkspace,
  "/accounting/zelle": ZellePaymentsWorkspace,
  "/accounting/deposits": DepositsWorkspace,
  "/accounting/credit-cards": CreditCardPaymentsWorkspace,
  "/accounting/accounts": ChartOfAccountsWorkspace,
  "/reports": ReportsWorkspace,
  "/analytics": AnalyticsWorkspace,
  "/users": UsersWorkspace,
  "/roles": RolesWorkspace,
  "/employees": EmployeesWorkspace,
  "/user-activities": UserActivitiesWorkspace,
  "/employee-titles": EmployeeTitlesWorkspace,
  "/employee-departments": EmployeeDepartmentsWorkspace,
  "/branches": BranchesWorkspace,
  "/settings": ConfigurationWorkspace,
};

export function isWorkspaceRoute(href: string): boolean {
  const pathname = href.split("?")[0] ?? href;
  return pathname in workspaceRegistry;
}

export function resolveWorkspaceNavLabelKey(href: string): string | null {
  const pathname = href.split("?")[0] ?? href;
  const navItem = findNavigationItemByHref(
    flattenAllNavigationItems(navigation, [...topNavigationItems, ...accountingClearingNavigationItems, ...barcodeNavigationItems, ...routeNavigationItems, ...invoiceNavigationItems, ...employeeNavigationItems]),
    pathname,
  );
  return navItem?.labelKey ?? null;
}

export function resolveWorkspaceLabel(href: string, locale: Locale = "en", fallback?: string): string {
  const pathname = href.split("?")[0] ?? href;
  const labelKey = resolveWorkspaceNavLabelKey(href);
  if (labelKey) return translate(locale, labelKey);
  return fallback ?? (pathname.replace(/^\//, "") || translate(locale, "shell.pageFallback"));
}

export function getWorkspaceTabDisplayLabel(
  tab: Pick<WorkspaceTab, "href" | "label" | "form">,
  locale: Locale,
): string {
  // Add/edit form tabs set an explicit label at open time (e.g. "Add customer", "Edit Acme Corp").
  if (tab.form) return tab.label;

  const labelKey = resolveWorkspaceNavLabelKey(tab.href);
  if (labelKey) return translate(locale, labelKey);
  return tab.label;
}

export function resolveWorkspaceComponent(href: string): ComponentType | null {
  const pathname = href.split("?")[0] ?? href;
  return workspaceRegistry[pathname] ?? null;
}
