import type { Permission } from "@/lib/auth/types/permission";

/** Portal page gates — aligned with emsys-api permission seed where applicable. */
export const PERMISSIONS = {
  invoiceResponsibilityAssign: { name: "canAssignInvoiceResponsibility", resourceType: "invoice_responsibility" },
  paymentResponsibilityAssign: { name: "canAssignPaymentResponsibility", resourceType: "payment_responsibility" },
 journalsView: {name:"canViewJournal", resourceType:"journal"},
 journalsReconcile: {name:"canReconcileJournal", resourceType:"journal"},
 journalsClear: {name:"canClearJournal", resourceType:"journal"},
 financialActivityView:{name:"canViewFinancialActivity",resourceType:"financial_activity"},
  predefinedRoutesView: { name: "canViewPredefinedRoute", resourceType: "predefined_route" },
  predefinedRoutesCreate: { name: "canCreatePredefinedRoute", resourceType: "predefined_route" },
  predefinedRoutesUpdate: { name: "canUpdatePredefinedRoute", resourceType: "predefined_route" },
  predefinedRoutesDelete: { name: "canDeletePredefinedRoute", resourceType: "predefined_route" },
  inventoryWorkflowRead: { name: "inventory.read", resourceType: "inventory" },
  dashboardView: { name: "canViewDashboard", resourceType: "dashboard" },
  clientsView: { name: "canViewCustomer", resourceType: "customer" },
  clientsCreate: { name: "canCreateCustomer", resourceType: "customer" },
  clientsUpdate: { name: "canUpdateCustomer", resourceType: "customer" },
  clientsDelete: { name: "canDeleteCustomer", resourceType: "customer" },
  pickupsView: { name: "canViewPickup", resourceType: "pickup" },
  routeAppointmentsView: { name: "canViewAssignedAppointments", resourceType: "pickup" },
  routeAppointmentsUpdate: { name: "canUpdateAssignedAppointments", resourceType: "pickup" },
  pickupsSyncLegacy: { name: "canSyncLegacyPickups", resourceType: "pickup" },
  /** Pickups submenu — API has no route/vehicle/dispatch seed; gate with pickup view. */
  routesView: { name: "canViewPickup", resourceType: "pickup" },
  /** `GET /vehicle-routes/{id}` — daily route detail (e.g. delivery exchange rate). */
  vehicleRoutesView: { name: "canViewVehicleRoute", resourceType: "vehicle_route" },
  vehiclesView: { name: "canViewPickup", resourceType: "pickup" },
  dispatchView: { name: "canViewPickup", resourceType: "pickup" },
  invoicePoolView: { name: "canViewInvoicePool", resourceType: "invoice_pool" },
  invoicePoolGenerate: { name: "canGenerateInvoicePool", resourceType: "invoice_pool" },
  invoicesPrint: { name: "canPrintInvoice", resourceType: "invoice" },
  invoicesView: { name: "canViewInvoice", resourceType: "invoice" },
  invoicesCreate: { name: "canCreateInvoice", resourceType: "invoice" },
  invoicesUpdate: { name: "canUpdateInvoice", resourceType: "invoice" },
  /** Deleting invoices and their documents; the API still enforces business rules. */
  invoicesDelete: { name: "canDeleteInvoice", resourceType: "invoice" },
  /** Create an invoice from an appointment with date, container and received-by auto-filled. */
  invoicesCreateAssigned: { name: "canCreateAssignedInvoice", resourceType: "invoice" },
  dailyRouteOperate: { name: "canOperateDailyRoute", resourceType: "daily_route_work" },
  invoicesSyncLegacy: { name: "canSyncLegacyInvoices", resourceType: "invoice" },
  invoicesManualNumber: { name: "canDisableAutomaticInvoiceNumber", resourceType: "invoice_manual_number" },
  invoicesApplyDiscount: { name: "canApplyInvoiceDiscount", resourceType: "invoice_discount" },
  /** Invoice items — no separate seed; gate with invoice view. */
  invoiceItemsView: { name: "canViewInvoice", resourceType: "invoice" },
  containersView: { name: "canViewContainer", resourceType: "container" },
  deliveriesUpdate: { name: "canUpdateDelivery", resourceType: "delivery" },
  deliveriesView: { name: "canViewDelivery", resourceType: "delivery" },
  routeDeliveriesView: { name: "canViewAssignedDeliveries", resourceType: "delivery" },
  routeDeliveriesUpdate: { name: "canUpdateAssignedDeliveries", resourceType: "delivery" },
  packagesView: { name: "canViewLabels", resourceType: "labels" },
  packagesUpdate: { name: "canUpdateLabels", resourceType: "labels" },
  barcodeStatusesView: { name: "canViewLabels", resourceType: "labels" },
  /**
   * Inventory — dedicated CRUD + list per resource. Until the API seeds these,
   * aliases still accept delivery/inventory view grants.
   */
  inventoryItemsList: { name: "canListInventoryItem", resourceType: "inventory_item" },
  inventoryItemsView: { name: "canViewInventoryItem", resourceType: "inventory_item" },
  inventoryItemsCreate: { name: "canCreateInventoryItem", resourceType: "inventory_item" },
  inventoryItemsUpdate: { name: "canUpdateInventoryItem", resourceType: "inventory_item" },
  inventoryItemsDelete: { name: "canDeleteInventoryItem", resourceType: "inventory_item" },
  inventoryStockList: { name: "canListInventoryStock", resourceType: "inventory_stock" },
  inventoryStockView: { name: "canViewInventoryStock", resourceType: "inventory_stock" },
  inventoryStockCreate: { name: "canCreateInventoryStock", resourceType: "inventory_stock" },
  inventoryStockUpdate: { name: "canUpdateInventoryStock", resourceType: "inventory_stock" },
  inventoryStockDelete: { name: "canDeleteInventoryStock", resourceType: "inventory_stock" },
  inventoryReceiptsList: { name: "canListInventoryReceipt", resourceType: "inventory_receipt" },
  inventoryReceiptsView: { name: "canViewInventoryReceipt", resourceType: "inventory_receipt" },
  inventoryReceiptsCreate: { name: "canCreateInventoryReceipt", resourceType: "inventory_receipt" },
  inventoryReceiptsUpdate: { name: "canUpdateInventoryReceipt", resourceType: "inventory_receipt" },
  inventoryReceiptsDelete: { name: "canDeleteInventoryReceipt", resourceType: "inventory_receipt" },
  inventoryDispatchesList: { name: "canListInventoryDispatch", resourceType: "inventory_dispatch" },
  inventoryDispatchesView: { name: "canViewInventoryDispatch", resourceType: "inventory_dispatch" },
  inventoryDispatchesCreate: { name: "canCreateInventoryDispatch", resourceType: "inventory_dispatch" },
  inventoryDispatchesUpdate: { name: "canUpdateInventoryDispatch", resourceType: "inventory_dispatch" },
  inventoryDispatchesDelete: { name: "canDeleteInventoryDispatch", resourceType: "inventory_dispatch" },
  /** Records how dispatched supplies were accounted for. Deliberately has no legacy alias. */
  inventoryDispatchesReconcile: { name: "canReconcileInventoryDispatch", resourceType: "inventory_dispatch" },
  /** Warehouse / custodian side of receipt, dispatch and reconciliation confirmations. No legacy aliases. */
  inventoryConfirmWarehouse: { name: "canConfirmInventoryWarehouse", resourceType: "inventory_confirmation" },
  inventoryConfirmCustodian: { name: "canConfirmInventoryCustodian", resourceType: "inventory_confirmation" },
  inventorySuppliersList: { name: "canListInventorySupplier", resourceType: "inventory_supplier" },
  inventorySuppliersView: { name: "canViewInventorySupplier", resourceType: "inventory_supplier" },
  inventorySuppliersCreate: { name: "canCreateInventorySupplier", resourceType: "inventory_supplier" },
  inventorySuppliersUpdate: { name: "canUpdateInventorySupplier", resourceType: "inventory_supplier" },
  inventorySuppliersDelete: { name: "canDeleteInventorySupplier", resourceType: "inventory_supplier" },
  /** Parent inventory route — list stock until a dedicated inventory permission exists. */
  inventoryView: { name: "canListInventoryStock", resourceType: "inventory_stock" },
  journalsCreate: { name: "canCreateJournal", resourceType: "journal" },
  /** `PUT /journals/{id}`; only journals in the current open closeout. */
  journalsUpdate: { name: "canUpdateJournal", resourceType: "journal" },
  incomeView: { name: "canViewIncomeStatement", resourceType: "income_statement" },
  /** Open a Cuadre (daily income statement). */
  incomeStatementsCreate: { name: "canCreateIncomeStatement", resourceType: "income_statement" },
  /**
   * Checks — dedicated CRUD + list. Roles seeded before canListCheck still list
   * via canViewCheck; income view still aliases older grants.
   */
  checksList: { name: "canListCheck", resourceType: "check" },
  checksView: { name: "canViewCheck", resourceType: "check" },
  checksCreate: { name: "canCreateCheck", resourceType: "check" },
  checksUpdate: { name: "canUpdateCheck", resourceType: "check" },
  checksDelete: { name: "canDeleteCheck", resourceType: "check" },
  /**
   * Loans — dedicated list/view/create plus named payment / increase / decrease.
   * Until tenants run seed-loan-permissions, journal and income view grants still
   * alias through VIEW_NAME_ALIASES (API also keeps a temporary journal fallback).
   */
  loansList: { name: "canListLoan", resourceType: "loan" },
  loansView: { name: "canViewLoan", resourceType: "loan" },
  loansCreate: { name: "canCreateLoan", resourceType: "loan" },
  loansPay: { name: "canPayLoan", resourceType: "loan" },
  loansIncrease: { name: "canIncreaseLoan", resourceType: "loan" },
  loansDecrease: { name: "canDecreaseLoan", resourceType: "loan" },
  /** Zelle / deposit / credit-card clearing directories — dedicated CRUD + list per resource. */
  zellePaymentsList: { name: "canListZellePayment", resourceType: "zelle_payment" },
  zellePaymentsView: { name: "canViewZellePayment", resourceType: "zelle_payment" },
  zellePaymentsCreate: { name: "canCreateZellePayment", resourceType: "zelle_payment" },
  zellePaymentsUpdate: { name: "canUpdateZellePayment", resourceType: "zelle_payment" },
  zellePaymentsDelete: { name: "canDeleteZellePayment", resourceType: "zelle_payment" },
  depositsList: { name: "canListDeposit", resourceType: "deposit" },
  depositsView: { name: "canViewDeposit", resourceType: "deposit" },
  depositsCreate: { name: "canCreateDeposit", resourceType: "deposit" },
  depositsUpdate: { name: "canUpdateDeposit", resourceType: "deposit" },
  depositsDelete: { name: "canDeleteDeposit", resourceType: "deposit" },
  creditCardPaymentsList: { name: "canListCreditCardPayment", resourceType: "credit_card_payment" },
  creditCardPaymentsView: { name: "canViewCreditCardPayment", resourceType: "credit_card_payment" },
  creditCardPaymentsCreate: { name: "canCreateCreditCardPayment", resourceType: "credit_card_payment" },
  creditCardPaymentsUpdate: { name: "canUpdateCreditCardPayment", resourceType: "credit_card_payment" },
  creditCardPaymentsDelete: { name: "canDeleteCreditCardPayment", resourceType: "credit_card_payment" },
  accountsView: { name: "canViewChartAccount", resourceType: "chart_account" },
  reportsView: { name: "canViewReport", resourceType: "report" },
    complaintsList: { name: "canListComplaint", resourceType: "complaint" },
  complaintsView: { name: "canViewComplaint", resourceType: "complaint" },
  /** Own logged complaints only (`loggedBy` = self). Not company-wide browse. */
  complaintsViewOwn: { name: "canViewOwnComplaint", resourceType: "complaint" },
  complaintsCreate: { name: "canCreateComplaint", resourceType: "complaint" },
  complaintsUpdate: { name: "canUpdateComplaint", resourceType: "complaint" },
  complaintsDelete: { name: "canDeleteComplaint", resourceType: "complaint" },
  complaintsAssign: { name: "canAssignComplaint", resourceType: "complaint_assign" },
  complaintsClose: { name: "canCloseComplaint", resourceType: "complaint_close" },
  complaintsReopen: { name: "canReopenComplaint", resourceType: "complaint_reopen" },

  usersView: { name: "canViewUser", resourceType: "user" },
  /** Roles UI — no seed; gate with user view until API adds role permissions. */
  rolesView: { name: "canViewUser", resourceType: "user" },
  /**
   * User Activity (audit log). Prefer dedicated seed when API adds it;
   * until then gate with user view (same as Security).
   */
  userActivitiesView: { name: "canViewUserActivity", resourceType: "user_activity" },
  employeeUserLink: { name: "canLinkEmployeeUser", resourceType: "employee_user_link" },
  employeesView: { name: "canViewEmployee", resourceType: "employee" },
  accountSettingsView: { name: "canViewSettings", resourceType: "settings" },
  employeeTitlesView: { name: "canViewEmployeeTitle", resourceType: "employee_title" },
  employeeTitlesCreate: { name: "canCreateEmployeeTitle", resourceType: "employee_title" },
  employeeTitlesUpdate: { name: "canUpdateEmployeeTitle", resourceType: "employee_title" },
  employeeTitlesDelete: { name: "canDeleteEmployeeTitle", resourceType: "employee_title" },
  invoicePoliciesList: { name: "canListInvoicePolicy", resourceType: "invoice_policy" },
  invoicePoliciesView: { name: "canViewInvoicePolicy", resourceType: "invoice_policy" },
  invoicePoliciesCreate: { name: "canCreateInvoicePolicy", resourceType: "invoice_policy" },
  invoicePoliciesUpdate: { name: "canUpdateInvoicePolicy", resourceType: "invoice_policy" },
  invoicePoliciesDelete: { name: "canDeleteInvoicePolicy", resourceType: "invoice_policy" },
  employeeDepartmentsView: { name: "canViewEmployeeDepartment", resourceType: "employee_department" },
  employeeDepartmentsCreate: { name: "canCreateEmployeeDepartment", resourceType: "employee_department" },
  employeeDepartmentsUpdate: { name: "canUpdateEmployeeDepartment", resourceType: "employee_department" },
  employeeDepartmentsDelete: { name: "canDeleteEmployeeDepartment", resourceType: "employee_department" },
  branchesList: { name: "canListBranch", resourceType: "branch" },
  branchesView: { name: "canViewBranch", resourceType: "branch" },
  branchesCreate: { name: "canCreateBranch", resourceType: "branch" },
  branchesUpdate: { name: "canUpdateBranch", resourceType: "branch" },
  branchesDelete: { name: "canDeleteBranch", resourceType: "branch" },
} satisfies Record<string, Permission>;

type PermissionChecker = (name: string, resourceType: string) => boolean;

/** Invoice creation includes both system allocation and manual-number choice. */
export function canChooseInvoiceNumber(hasPermission: PermissionChecker): boolean {
  return [
    PERMISSIONS.invoicesCreate,
    PERMISSIONS.invoicesCreateAssigned,
    PERMISSIONS.invoicesManualNumber,
  ].some((permission) => hasPermission(permission.name, permission.resourceType));
}

export function permissionKey(permission: Permission): string {
  return `${permission.resourceType}:${permission.name}`.toLowerCase();
}

const INVENTORY_CRUD_PERMISSIONS: Permission[] = [
  PERMISSIONS.inventoryItemsList,
  PERMISSIONS.inventoryItemsView,
  PERMISSIONS.inventoryItemsCreate,
  PERMISSIONS.inventoryItemsUpdate,
  PERMISSIONS.inventoryItemsDelete,
  PERMISSIONS.inventoryStockList,
  PERMISSIONS.inventoryStockView,
  PERMISSIONS.inventoryStockCreate,
  PERMISSIONS.inventoryStockUpdate,
  PERMISSIONS.inventoryStockDelete,
  PERMISSIONS.inventoryReceiptsList,
  PERMISSIONS.inventoryReceiptsView,
  PERMISSIONS.inventoryReceiptsCreate,
  PERMISSIONS.inventoryReceiptsUpdate,
  PERMISSIONS.inventoryReceiptsDelete,
  PERMISSIONS.inventoryDispatchesList,
  PERMISSIONS.inventoryDispatchesView,
  PERMISSIONS.inventoryDispatchesCreate,
  PERMISSIONS.inventoryDispatchesUpdate,
  PERMISSIONS.inventoryDispatchesDelete,
  PERMISSIONS.inventorySuppliersList,
  PERMISSIONS.inventorySuppliersView,
  PERMISSIONS.inventorySuppliersCreate,
  PERMISSIONS.inventorySuppliersUpdate,
  PERMISSIONS.inventorySuppliersDelete,
];

const INVENTORY_LEGACY_GRANTS = ["delivery:canviewdelivery", "inventory:canviewinventory"] as const;
const INVENTORY_LEGACY_VIEW_NAMES = ["canviewdelivery", "canviewinventory"] as const;

const INVENTORY_GRANT_ALIASES: Record<string, readonly string[]> = Object.fromEntries(
  INVENTORY_CRUD_PERMISSIONS.map((permission) => [permissionKey(permission), INVENTORY_LEGACY_GRANTS]),
);

const INVENTORY_VIEW_NAME_ALIASES: Record<string, readonly string[]> = Object.fromEntries(
  INVENTORY_CRUD_PERMISSIONS.map((permission) => [
    permission.name.toLowerCase(),
    INVENTORY_LEGACY_VIEW_NAMES,
  ]),
);

/**
 * Legacy or alternate API grants that still satisfy a portal permission check.
 * Keys use permissionKey() of the portal-required permission.
 */
const PERMISSION_GRANT_ALIASES: Record<string, readonly string[]> = {
  ...INVENTORY_GRANT_ALIASES,
  "dashboard:canviewdashboard": ["settings:canviewsettings", "settings:canviewdashboard"],
  "settings:canviewsettings": ["settings:canviewdashboard", "dashboard:canviewdashboard"],
  "customer:canviewcustomer": ["client:canviewclient"],
  "customer:cancreatecustomer": ["client:cancreateclient"],
  "customer:canupdatecustomer": ["client:canupdateclient"],
  "customer:candeletecustomer": ["client:candeleteclient"],
  "income_statement:canviewincomestatement": ["income:canviewincome"],
  "check:canlistcheck": [
    "check:canviewcheck",
    "income_statement:canviewincomestatement",
    "income:canviewincome",
  ],
  "check:canviewcheck": [
    "income_statement:canviewincomestatement",
    "income:canviewincome",
    "check:canlistcheck",
  ],
  "check:cancreatecheck": [
    "income_statement:canviewincomestatement",
    "income:canviewincome",
  ],
  "check:canupdatecheck": [
    "income_statement:canviewincomestatement",
    "income:canviewincome",
  ],
  "check:candeletecheck": [
    "income_statement:canviewincomestatement",
    "income:canviewincome",
  ],
  "chart_account:canviewchartaccount": ["account:canviewaccount"],
  "pickup:canviewpickup": [
    "route:canviewroute",
    "vehicle:canviewvehicle",
    "dispatch:canviewdispatch",
  ],
  "invoice:canviewinvoice": ["invoiceitem:canviewinvoiceitem"],
  "delivery:canviewdelivery": ["inventory:canviewinventory"],
  "user:canviewuser": ["role:canviewrole"],
  "user_activity:canviewuseractivity": ["user:canviewuser"],
  "branch:canlistbranch": ["branch:canviewbranch"],
  "branch:canviewbranch": ["settings:canviewsettings"],
};

/** Permission names that satisfy a required view when resource types differ in legacy data. */
const VIEW_NAME_ALIASES: Record<string, readonly string[]> = {
  canviewassignedappointments: ["canviewassignedappointments", "canviewpickup", "canviewroute", "canviewvehicle", "canviewdispatch"],
  canviewassigneddeliveries: ["canviewassigneddeliveries", "canviewdelivery", "canviewinventory"],
  canviewdashboard: ["canviewdashboard", "canviewsettings"],
  canviewsettings: ["canviewdashboard", "canviewsettings"],
  canviewcustomer: ["canviewclient", "canviewcustomer"],
  cancreatecustomer: ["cancreateclient", "cancreatecustomer"],
  canupdatecustomer: ["canupdateclient", "canupdatecustomer"],
  candeletecustomer: ["candeleteclient", "candeletecustomer"],
  canviewincomestatement: ["canviewincome", "canviewincomestatement"],
  canlistcheck: [
    "canlistchecks",
    "canviewcheck",
    "canviewchecks",
    "canviewincomestatement",
    "canviewincome",
  ],
  canviewcheck: [
    "canviewincomestatement",
    "canviewincome",
    "canviewchecks",
    "canlistcheck",
    "canlistchecks",
  ],
  cancreatecheck: ["canviewincomestatement", "canviewincome", "cancreatechecks"],
  canupdatecheck: ["canviewincomestatement", "canviewincome", "canupdatechecks"],
  candeletecheck: ["canviewincomestatement", "canviewincome", "candeletechecks"],
  canlistloan: [
    "canlistloan",
    "canviewloan",
    "canviewjournal",
    "canlistjournal",
  ],
  canviewloan: [
    "canviewloan",
    "canviewjournal",
    "canlistjournal",
  ],
  cancreateloan: ["cancreateloan", "cancreatejournal"],
  canpayloan: ["canpayloan", "cancreatejournal"],
  canincreaseloan: ["canincreaseloan", "cancreatejournal"],
  candecreaseloan: ["candecreaseloan", "cancreatejournal"],
  canviewchartaccount: ["canviewaccount", "canviewchartaccount"],
  canviewpickup: ["canviewroute", "canviewvehicle", "canviewdispatch"],
  canviewinvoice: ["canviewinvoiceitem"],
  ...INVENTORY_VIEW_NAME_ALIASES,
  canviewdelivery: ["canviewinventory"],
  canviewuser: ["canviewrole"],
  canviewuseractivity: ["canviewuser", "canviewuseractivity"],
  canlistbranch: ["canlistbranch", "canviewbranch"],
  canviewbranch: ["canviewsettings", "canviewbranch"],
};

function grantedByViewName(requiredName: string, grantedKeys: ReadonlySet<string>): boolean {
  const required = requiredName.toLowerCase();
  const accepted = new Set([required, ...(VIEW_NAME_ALIASES[required] ?? [])]);

  for (const key of Array.from(grantedKeys)) {
    const name = key.split(":").pop();
    if (name && accepted.has(name)) return true;
  }

  return false;
}

export function permissionIsGranted(
  required: Permission,
  grantedKeys: ReadonlySet<string>,
): boolean {
  if (grantedKeys.has("*:*")) return true;

  const requiredKey = permissionKey(required);
  // Responsibility assignment has no legacy name-only or route-operation fallback.
  if (
    requiredKey === permissionKey(PERMISSIONS.invoiceResponsibilityAssign) ||
    requiredKey === permissionKey(PERMISSIONS.paymentResponsibilityAssign)
  ) return grantedKeys.has(requiredKey);

  const scoped = grantedKeys.has("daily_route_work:canoperatedailyroute") && !grantedKeys.has("daily_route_work:canmanagedailyrouterecords");
  if (scoped && requiredKey === "change_request:canapprovechangerequest") return false;
  // Route-scoped Appointment Supervisors may complete and reorder only their
  // assigned pickups. The API rechecks the named grant and route ownership.
  if (scoped && requiredKey === permissionKey(PERMISSIONS.routeAppointmentsUpdate)) {
    return grantedKeys.has(requiredKey);
  }
  if(scoped && ["pickup","invoice","journal","loan","labels","inventory_dispatch"].includes(required.resourceType.toLowerCase())) {
    if(/^can(update|delete|void|reconcile|clear|annotate)/i.test(required.name)) return false;
    if(/^can(view|list|create|pay|increase|decrease)/i.test(required.name)) return true;
  }
  if(requiredKey === "change_request:canviewchangerequest" && (grantedKeys.has("change_request:cancreatechangerequest") || grantedKeys.has("change_request:canapprovechangerequest"))) return true;
  if (grantedKeys.has(requiredKey)) return true;

  const aliases = PERMISSION_GRANT_ALIASES[requiredKey];
  if (aliases?.some((key) => grantedKeys.has(key))) return true;

  return grantedByViewName(required.name, grantedKeys);
}
