"use client";

import { ArrowRight, ClipboardList, Container as ContainerIcon, Receipt, Route, UserCheck, UserPlus, UserRound, Users, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useResponsibilityAccess } from "@/lib/accounting/daily-income/use-responsibility-access";
import { canSelectResponsibleRoute } from "@/lib/accounting/daily-income/responsibility";
import { useResponsibilityRequiredRecoveryAction } from "@/components/accounting/open-employees-recovery-action";
import { invoiceSelfResponsibility } from "@/lib/invoices/responsibility";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFormEnterNavigation, selectFormFieldTextOnFocus } from "@/hooks/use-form-enter-navigation";
import { ContainerForm } from "@/components/containers/container-form";

import { CustomerAddAddressDialog } from "@/components/customers/customer-add-address-dialog";
import { CustomerPartySelect } from "@/components/customers/customer-party-select";
import { EmployeeForm } from "@/components/employees/employee-form";
import { FieldEntityActions } from "@/components/forms/field-entity-actions";
import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";

import { ActiveRouteSection } from "@/components/pickup-delivery-routes/pickup-delivery-route-section";

import {
  CompactActionDialogContent,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { ChoiceTiles } from "@/components/ui/choice-tiles";
import { Dialog } from "@/components/ui/dialog";
import { DateInput } from "@/components/ui/date-input";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { InvoiceNumberModeFields } from "@/components/invoices/invoice-number-switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/searchable-select";
import { CustomerContactSummary } from "@/components/orders/customer-contact-summary";
import { UnverifiedAddressNotice } from "@/components/addresses/unverified-address-notice";
import { InvoiceLineItemsEditor } from "@/components/invoices/invoice-line-items-editor";
import { WizardField } from "@/components/invoices/invoice-wizard-field";
import { focusInvoiceWizardField } from "@/components/invoices/invoice-wizard-focus";
import {
  selectAllFieldTextOnFocus,
  wizardInputFieldProps,
  wizardSelectClassNameFor,
  wizardSelectFieldProps,
} from "@/components/invoices/invoice-wizard-styles";
import { useIsGoogleMapsConfigured } from "@/lib/company/hooks/use-current-company";

import { useApplyCustomerOnTabReturn } from "@/lib/customers/hooks/use-apply-customer-on-tab-return";
import { useTranslation } from "@/lib/i18n";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { formatFormMutationError } from "@/lib/errors";
import { useContainerPicker, useCreateContainer } from "@/lib/containers/hooks/use-containers";
import {
  createEmptyContainerForm,
  type ContainerFormValues,
} from "@/lib/containers/types";
import { useEnsureCustomerDetail } from "@/lib/customers/hooks/use-customers";
import { CUSTOMER_TYPE_RECEIVER, CUSTOMER_TYPE_SENDER, coreAddressHasContent, customerHasUnverifiedPrimaryAddress, getCustomerPrimaryCoreAddress, type Customer } from "@/lib/customers/types";
import { formatContainerIdLabel, formatContainerLabel } from "@/lib/containers/display";
import {
  formatInvoiceDate,
  formatInvoiceMoney,
} from "@/lib/invoices/display";
import { INVOICE_WIZARD_FIELDS } from "@/lib/invoices/invoice-wizard-validation";
import { getPrimaryPhoneDisplayNumber } from "@/lib/phones/phones";
import { buildTransactionAssigneeOptions, resolveDailyRouteSupervisor } from "@/lib/accounting/daily-income/assignee";
import { useInvoicePaymentLocations } from "@/lib/invoices/hooks/use-invoice-payment-locations";
import {
  useCreateEmployee,
  useEmployeePicker,
  useEmployeeSearch,
  useEnsureEmployeeDetail,
} from "@/lib/employees/hooks/use-employees";
import { useApplyCreatedOnTabReturn } from "@/lib/layout/hooks/use-apply-created-on-tab-return";
import {
  createEmptyEmployeeForm,
  type Employee,
  type EmployeeFormValues,
} from "@/lib/employees/types";
import {
  isInvoiceEmployeePickupSource,
  mapPaymentLocationToPaidRegion,
  computeInvoiceBalance,
  createEmptyInvoiceForm,
  resetInvoiceFormForNextEntry,
  resolveLineTotal,
  type InvoiceFormSubmitResult,
  type InvoiceFormValues,
} from "@/lib/invoices/types";
import { useItemPicker } from "@/lib/items/hooks/use-items";
import {
  PICKUP_ROUTE_FORM_FEATURE,
  PICKUP_ROUTES_DIRECTORY_VARIANT,
} from "@/lib/pickup-delivery-routes/directory-variant";
import {
  buildActiveRouteAssignmentOptions,
} from "@/lib/pickup-delivery-routes/display";
import { isDeliveryBranchCode } from "@/lib/pickup-delivery-routes/types";
import {
  useActiveRoutePicker,
  useEnsurePickupRouteDetail,
} from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import type { ActiveRoute } from "@/lib/pickup-delivery-routes/types";
import { DEFAULT_ORDER_LIST_PARAMS, getUniqueOrderReceivers, type Order } from "@/lib/orders/types";
import { useOrder, useOrderSearch, useOrders } from "@/lib/orders/hooks/use-orders";
import { cn } from "@/lib/utils";

type InvoiceFormProps = {
  responsibilityLocked?: boolean;
  initialValues?: InvoiceFormValues;
  isEditing?: boolean;
  updatedAt?: string;
  submitLabel: string;
  externalError?: string | null;
  onSubmit: (
    values: InvoiceFormValues,
  ) => InvoiceFormSubmitResult | Promise<InvoiceFormSubmitResult>;
  onFormErrorChange?: (error: string | null) => void;
  onCancel: () => void;
  /** When set, only the matching section is rendered (wizard mode). */
  wizardStep?: 1 | 2 | 3;
  wizardTotalSteps?: number;
  appearance?: "default" | "wizard" | "phoneWizard";
  showFooter?: boolean;
  /**
   * Focused quick-edit surface: only that slice of the form is shown.
   * Dialog hosts own CompactActionDialog footer (`showFooter={false}`).
   */
  quickEdit?: "details" | "sender" | "receiver" | "lineItems" | "number";
  /** Edit: allow changing invoice number only for API `numberSource: manual`. */
  invoiceNumberEditable?: boolean;
  /**
   * Posted Daily Income surcharge kept when editing merchandise prices.
   * Included in the quick-edit balance reference; not editable here.
   */
  postedSurcharge?: number;
  /** Optional form element id so an external dialog footer can submit. */
  formId?: string;
  /**
   * Ask where the invoice will be paid on the invoice-details step (step 1 /
   * details section). Daily-income wizards may still show the same field on
   * the payment step for convenience.
   */
  showPaymentLocation?: boolean;
  onValuesChange?: (values: InvoiceFormValues) => void;
  /** Wizard Next: called when Enter completes the last navigable field. */
  onContinue?: () => void;
  /** Focus this field after a wizard validation error. */
  focusFieldId?: string | null;
  focusFieldKey?: number;
  /** Open this line item in edit mode when the line-items step mounts. */
  requestEditLineItemId?: string | null;
  /** Preselect the newest container when the form opens without one (new invoices only). */
  defaultToLatestContainer?: boolean;
  /**
   * Assigned invoice details and sender are fixed by the appointment.
   */
  assignedMode?: boolean;
};

function ReadOnlyField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-muted/20 px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-sm font-medium text-foreground [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

type PartySide = "sender" | "receiver";
type AddAddressTarget = {
  side: PartySide;
  customer: Customer;
};

/** Sender name, phone, and street let users find a pickup without knowing the order id. */
function buildPickupSearchKeywords(order: Order): string[] {
  const sender = order.sender;
  if (!sender) return [];

  const keywords: string[] = [];
  const name = sender.name.trim();
  if (name) keywords.push(name);

  for (const phone of sender.phones) {
    if (phone.number) keywords.push(phone.number);
    if (phone.displayNumber) keywords.push(phone.displayNumber);
  }

  const primaryAddress = getCustomerPrimaryCoreAddress(sender);
  if (primaryAddress.address1) keywords.push(primaryAddress.address1);

  return keywords;
}

function buildPickupOptionDescriptionLines(order: Order): string[] {
  const sender = order.sender;
  if (!sender) return [];

  const phone = getPrimaryPhoneDisplayNumber(sender.phones);
  const address1 = getCustomerPrimaryCoreAddress(sender).address1.trim();
  return [phone, address1].filter((line) => line.trim());
}

function orderToPickupSelectOption(order: Order): SearchableSelectOption {
  const senderName = order.sender?.name?.trim() ?? "";
  return {
    value: String(order.id),
    label: senderName ? `#${order.id} ${senderName}` : `#${order.id}`,
    descriptionLines: buildPickupOptionDescriptionLines(order),
    keywords: buildPickupSearchKeywords(order),
  };
}

const getPickupReceivers = getUniqueOrderReceivers;

function receiverToPickupSelectOption(receiver: Customer): SearchableSelectOption {
  const phone = getPrimaryPhoneDisplayNumber(receiver.phones);
  const address = getCustomerPrimaryCoreAddress(receiver);
  const location = [address.address1, address.city].map((part) => part.trim()).filter(Boolean).join(", ");
  return {
    value: receiver.id,
    label: receiver.name,
    descriptionLines: [phone, location].filter((line) => line.trim()),
    keywords: [receiver.name, phone, address.address1, address.city].filter((value) => value.trim()),
  };
}

function PartyFieldActions({
  hasSelection,
  onAdd,
  onEdit,
}: {
  hasSelection: boolean;
  onAdd?: () => void;
  onEdit?: () => void;
}) {
  return (
    <FieldEntityActions
      hasSelection={hasSelection}
      onAdd={onAdd}
      onEdit={onEdit}
      addIcon={UserPlus}
    />
  );
}

export function InvoiceForm({
  responsibilityLocked = false,
  initialValues,
  isEditing = false,
  submitLabel,
  externalError = null,
  onSubmit,
  onFormErrorChange,
  onCancel,
  wizardStep,
  appearance = "default",
  showFooter = true,
  quickEdit,
  invoiceNumberEditable,
  postedSurcharge = 0,
  formId,
  showPaymentLocation = true,
  onValuesChange,
  onContinue,
  focusFieldId = null,
  focusFieldKey = 0,
  requestEditLineItemId = null,
  defaultToLatestContainer = false,
  assignedMode = false,
}: InvoiceFormProps) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const responsibility = useResponsibilityAccess("INVOICE");
  const responsibilityReadOnly = responsibilityLocked || isEditing && !responsibility.canAssign;
  const canViewCustomers = hasPermission(PERMISSIONS.clientsView.name, PERMISSIONS.clientsView.resourceType);
  const canCreateCustomers = hasPermission(PERMISSIONS.clientsCreate.name, PERMISSIONS.clientsCreate.resourceType);
  const canEditReceiver = !assignedMode && hasPermission(PERMISSIONS.clientsUpdate.name, PERMISSIONS.clientsUpdate.resourceType);
  const canUseManualNumber = hasPermission(PERMISSIONS.invoicesManualNumber.name, PERMISSIONS.invoicesManualNumber.resourceType);
  const googleMapsConfigured = useIsGoogleMapsConfigured();
  const isPhoneWizard = appearance === "phoneWizard";
  const isWizard = appearance === "wizard" || isPhoneWizard;
  const { data: containersData } = useContainerPicker();
  const ordersQuery = useOrders(DEFAULT_ORDER_LIST_PARAMS);
  const { openFormTab, isDesktopTabs } = useWorkspaceTabs();
  const ensureCustomerDetail = useEnsureCustomerDetail();
  const ensureEmployeeDetail = useEnsureEmployeeDetail();
  const ensurePickupRouteDetail = useEnsurePickupRouteDetail();
  const { markPendingAdd } = useApplyCreatedOnTabReturn((feature, id) => {
    if (feature === "containers") {
      updateField("containerId", id);
      return;
    }
    if (feature === "employees") {
      ensureEmployeeDetail(id)
        .then(applyCreatedEmployee)
        .catch(() => setFormError(t("invoices.form.validation.createdEmployeeLoadFailed")));
      return;
    }
    if (feature === PICKUP_ROUTE_FORM_FEATURE) {
      ensurePickupRouteDetail(id)
        .then(selectCreatedRoute)
        .catch(() => setFormError(t("invoices.form.validation.createdRouteLoadFailed")));
    }
  });

  const { data: itemsData } = useItemPicker();
  const containers = containersData?.items ?? [];
  const defaultOrders = useMemo(() => ordersQuery.data?.items ?? [], [ordersQuery.data?.items]);
  const catalogItems = itemsData?.items ?? [];

  const [draftValues, setValues] = useState<InvoiceFormValues>(
    () => {
      const initial = initialValues ?? createEmptyInvoiceForm();
      return !isEditing && !canUseManualNumber ? { ...initial, autoGenerateNumber: true } : initial;
    },
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [addAddressTarget, setAddAddressTarget] = useState<AddAddressTarget | null>(null);
  const [entityDialog, setEntityDialog] = useState<"container" | "employee" | "route" | null>(null);
  const [entityError, setEntityError] = useState<string | null>(null);
  const [pickupQuery, setPickupQuery] = useState("");
  const [pickupEmployeeQuery, setPickupEmployeeQuery] = useState("");
  const navigateOnEnter = useFormEnterNavigation({
    advanceTextareas: Boolean(onContinue),
    submitOnLast: !onContinue,
    onComplete: onContinue,
  });
  const handleEnterNavigation = navigateOnEnter;
  const createContainerMutation = useCreateContainer();
  const createEmployeeMutation = useCreateEmployee();

  const pickupRoutesQuery = useActiveRoutePicker("pickup", 200);
  const pickupRoutes = useMemo(
    () => (pickupRoutesQuery.data?.items ?? []).filter(
      (route) => !isDeliveryBranchCode(route.branch?.code) && canSelectResponsibleRoute(route, responsibility.canAssign, responsibility.ownEmployee?.id),
    ),
    [pickupRoutesQuery.data?.items, responsibility.canAssign, responsibility.ownEmployee?.id],
  );
  const values = useMemo(() => {
    // Keep an in-progress Daily route choice (tile selected, route not picked yet).
    // Without this, route && some(id) is false for an empty routeId and the memo
    // snaps unauthorized users back to "Me" — tile flickers and never sticks.
    const routeChoiceAllowed =
      draftValues.pickupSource === "route" &&
      (!draftValues.routeId.trim() ||
        pickupRoutes.some((route) => route.id === draftValues.routeId));
    if (
      isEditing ||
      responsibilityLocked ||
      !responsibility.ready ||
      responsibility.canAssign ||
      draftValues.pickupSource === "creator" ||
      routeChoiceAllowed
    ) {
      return draftValues;
    }
    return { ...draftValues, ...invoiceSelfResponsibility() };
  }, [draftValues, isEditing, responsibilityLocked, responsibility.ready, responsibility.canAssign, pickupRoutes]);
  const paymentLocations = useInvoicePaymentLocations(showPaymentLocation);
  const employeesQuery = useEmployeePicker(200, {
    active: true,
    enabled: responsibility.canAssign,
  });
  const debouncedPickupEmployeeQuery = useDebouncedValue(pickupEmployeeQuery, 300).trim();
  const pickupEmployeeSearch = useEmployeeSearch(
    debouncedPickupEmployeeQuery
      ? { field: "name", operator: "contains", value: debouncedPickupEmployeeQuery }
      : undefined,
    { enabled: !values.routeId && responsibility.canAssign },
  );
  const pickupRouteOptions = useMemo(
    () => buildActiveRouteAssignmentOptions(pickupRoutes, t),
    [pickupRoutes, t],
  );
  const pickupSourceEmployees = useMemo(() => {
    const source = debouncedPickupEmployeeQuery
      ? (pickupEmployeeSearch.data?.items ?? [])
      : (employeesQuery.data?.items ?? []);

    return source.filter(
      (employee) => employee.active && !isDeliveryBranchCode(employee.branch.code),
    );
  }, [
    debouncedPickupEmployeeQuery,
    employeesQuery.data?.items,
    pickupEmployeeSearch.data?.items,
  ]);
  const pickupEmployeeOptions = useMemo(() => {
    const options = buildTransactionAssigneeOptions(pickupSourceEmployees);
    if (
      values.pickupEmployeeId &&
      !options.some((option) => option.value === values.pickupEmployeeId)
    ) {
      const name = values.pickupEmployeeName.trim();
      if (name) {
        options.unshift({ value: values.pickupEmployeeId, label: name });
      }
    }
    return options;
  }, [pickupSourceEmployees, values.pickupEmployeeId, values.pickupEmployeeName]);

  const commitValues = useCallback(
    (updater: InvoiceFormValues | ((current: InvoiceFormValues) => InvoiceFormValues)) => {
      setValues((current) => (typeof updater === "function" ? updater(current) : updater));
    },
    [],
  );

  const { markPendingPartyEdit, markPendingPartyAdd } = useApplyCustomerOnTabReturn((side, customer, { mode }) => {
    if (side === "sender") {
      commitValues((current) => {
        const currentId = current.senderId?.trim() || current.sender?.id?.trim() || "";
        if (mode === "edit" && currentId && currentId !== customer.id) {
          return current;
        }
        return { ...current, senderId: customer.id, sender: customer };
      });
    } else {
      commitValues((current) => {
        const currentId = current.receiverId?.trim() || current.receiver?.id?.trim() || "";
        if (mode === "edit" && currentId && currentId !== customer.id) {
          return current;
        }
        return { ...current, receiverId: customer.id, receiver: customer };
      });
    }
    setFormError(null);
  });

  useEffect(() => {
    if (isWizard) return;

    const initial = initialValues ?? createEmptyInvoiceForm();
    setValues(!isEditing && !canUseManualNumber ? { ...initial, autoGenerateNumber: true } : initial);
    setFormError(null);
  }, [initialValues, isWizard, isEditing, canUseManualNumber]);

  // Containers come sorted newest-first (id:desc); apply once so a user-cleared field stays cleared.
  const latestContainerId = containers[0] ? String(containers[0].id) : "";
  const appliedLatestContainerRef = useRef(false);
  useEffect(() => {
    if (!defaultToLatestContainer || appliedLatestContainerRef.current || !latestContainerId) return;
    appliedLatestContainerRef.current = true;
    commitValues((current) =>
      current.containerId ? current : { ...current, containerId: latestContainerId },
    );
  }, [commitValues, defaultToLatestContainer, latestContainerId]);

  useEffect(() => {
    onValuesChange?.(values);
  }, [onValuesChange, values]);

  const showAllSections = wizardStep == null && quickEdit == null;
  const showDetailsSection =
    quickEdit === "details" || quickEdit === "number"
      ? true
      : quickEdit
        ? false
        : showAllSections || wizardStep === 1;
  const showPartiesSection =
    quickEdit === "sender" || quickEdit === "receiver"
      ? true
      : quickEdit
        ? false
        : showAllSections || wizardStep === 2;
  const showLineItemsSection =
    quickEdit === "lineItems"
      ? true
      : quickEdit
        ? false
        : showAllSections || wizardStep === 3;
  const showTotalsSection =
    !quickEdit && (showAllSections || wizardStep === 3) && !isWizard;
  const showInvoiceNumberField = quickEdit !== "details";
  const partyFocus =
    quickEdit === "sender" || quickEdit === "receiver" ? quickEdit : "both";
  const canEditInvoiceNumberField =
    invoiceNumberEditable ?? (isEditing ? canUseManualNumber : true);

  const debouncedPickupQuery = useDebouncedValue(pickupQuery, 300).trim();
  const pickupSearch = useOrderSearch(
    debouncedPickupQuery ? { value: debouncedPickupQuery } : undefined,
    { limit: 40 },
  );
  const selectedPickupQuery = useOrder(values.pickupId || null, Boolean(values.pickupId));

  const pickupSearchResults = useMemo(() => pickupSearch.data?.items ?? [], [pickupSearch.data?.items]);

  const pickupSelectOptions = useMemo(() => {
    const source = debouncedPickupQuery ? pickupSearchResults : defaultOrders;
    const options = source.map(orderToPickupSelectOption);

    const selectedOrder =
      source.find((order) => String(order.id) === values.pickupId) ??
      (selectedPickupQuery.data && String(selectedPickupQuery.data.id) === values.pickupId
        ? selectedPickupQuery.data
        : null);

    if (selectedOrder && !source.some((order) => String(order.id) === values.pickupId)) {
      options.unshift(orderToPickupSelectOption(selectedOrder));
    }

    return options;
  }, [
    debouncedPickupQuery,
    defaultOrders,
    pickupSearchResults,
    selectedPickupQuery.data,
    values.pickupId,
  ]);

  function findPickupOrder(pickupId: string): Order | undefined {
    if (!pickupId) return undefined;
    return (
      pickupSearchResults.find((order) => String(order.id) === pickupId) ??
      defaultOrders.find((order) => String(order.id) === pickupId) ??
      (selectedPickupQuery.data && String(selectedPickupQuery.data.id) === pickupId
        ? selectedPickupQuery.data
        : undefined)
    );
  }

  const pickupReceivers = getPickupReceivers(findPickupOrder(values.pickupId));
  const pickupReceiverOptions = pickupReceivers.map(receiverToPickupSelectOption);
  const pickupReceiverValue = pickupReceivers.some((receiver) => receiver.id === values.receiverId)
    ? values.receiverId
    : "";

  function updateField<K extends keyof InvoiceFormValues>(key: K, value: InvoiceFormValues[K]) {
    commitValues((current) => ({ ...current, [key]: value }));
    setFormError(null);
  }

  function focusWizardPrimaryAction() {
    const wizardRoot = document.querySelector('[data-testid="invoice-form-wizard"]');
    const button =
      wizardRoot?.querySelector<HTMLButtonElement>("[data-wizard-primary]:not(:disabled)") ??
      document.querySelector<HTMLButtonElement>("#wizard-next:not(:disabled), [data-wizard-primary]:not(:disabled)");
    if (!button) return false;
    button.focus();
    return document.activeElement === button;
  }

  function focusPickupSourceFollowUp(next: "creator" | "supervisor" | "route") {
    const focus = () => {
      // New invoices: continue the keyboard path after the tile choice.
      // Supervisor / daily route → their picker. Me → Next (no dependent field).
      // Edits keep focus on the tile so remounted SearchableSelects do not
      // auto-open from dialog focus recovery.
      if (!isEditing && (next === "supervisor" || next === "route")) {
        const picker = document.getElementById(
          next === "supervisor" ? "pickupEmployeeId" : "routeId",
        );
        if (picker) {
          picker.focus();
          return document.activeElement === picker;
        }
        return false;
      }
      if (!isEditing && next === "creator") {
        return focusWizardPrimaryAction();
      }
      const tile = document.getElementById(`invoice-pickup-source-${next}`);
      tile?.focus();
      return Boolean(tile) && document.activeElement === tile;
    };

    window.requestAnimationFrame(() => {
      if (focus()) return;
      window.setTimeout(focus, 50);
    });
  }

  function updatePickupSource(next: "creator" | "supervisor" | "route") {
    // Re-clicking the active tile must not clear the supervisor / route already chosen.
    const alreadySelected =
      (next === "creator" && draftValues.pickupSource === "creator") ||
      (next === "supervisor" && isInvoiceEmployeePickupSource(draftValues.pickupSource)) ||
      (next === "route" && draftValues.pickupSource === "route");

    if (!alreadySelected) {
      if (next === "creator") {
        commitValues((current) => ({ ...current, ...invoiceSelfResponsibility() }));
        setFormError(null);
      } else if (next === "supervisor") {
        commitValues((current) => ({
          ...current,
          pickupSource: "office",
          pickupEmployeeId: "",
          pickupEmployeeName: "",
          officeBranchId: "",
          officeBranchName: "",
          routeId: "",
          routeCrewId: "",
          routeCrewName: "",
        }));
        setFormError(null);
      } else {
        commitValues((current) => ({
          ...current,
          pickupSource: "route",
          pickupEmployeeId: "",
          pickupEmployeeName: "",
          officeBranchId: "",
          officeBranchName: "",
          routeId: "",
          routeCrewId: "",
          routeCrewName: "",
        }));
        setFormError(null);
      }
    }

    focusPickupSourceFollowUp(next);
  }

  function updatePickupRoute(routeId: string) {
    const route = pickupRoutes.find((entry) => entry.id === routeId);
    const supervisor = resolveDailyRouteSupervisor(route);
    commitValues((current) => ({
      ...current,
      pickupSource: "route",
      pickupEmployeeId: supervisor ? String(supervisor.id) : "",
      pickupEmployeeName: supervisor?.name ?? "",
      officeBranchId: "",
      officeBranchName: "",
      routeId,
      routeCrewId: "",
      routeCrewName: route?.name ?? "",
    }));
    setFormError(null);
  }

  function updatePickupEmployee(employeeId: string) {
    const employee = pickupSourceEmployees.find((entry) => String(entry.id) === employeeId);
    commitValues((current) => ({
      ...current,
      pickupSource: "office",
      pickupEmployeeId: employeeId,
      pickupEmployeeName: employee?.name ?? "",
      officeBranchId: employee ? String(employee.branch.id) : "",
      officeBranchName: employee
        ? `${employee.branch.code} — ${employee.branch.name}`.trim()
        : "",
      routeId: "",
      routeCrewId: "",
      routeCrewName: "",
    }));
    setFormError(null);
  }

  function openAddContainer() {
    if (isDesktopTabs) {
      markPendingAdd("containers");
      openFormTab({
        feature: "containers",
        baseHref: "/containers",
        mode: "add",
        label: t("containers.actions.add"),
        closeOnSave: true,
      });
      return;
    }
    setEntityError(null);
    setEntityDialog("container");
  }

  function openAddEmployee() {
    if (isDesktopTabs) {
      markPendingAdd("employees");
      openFormTab({
        feature: "employees",
        baseHref: "/employees",
        mode: "add",
        label: t("employees.actions.add"),
        closeOnSave: true,
      });
      return;
    }
    setEntityError(null);
    setEntityDialog("employee");
  }

  function applyCreatedEmployee(employee: Employee) {
    commitValues((current) => ({
      ...current,
      pickupSource: "office",
      pickupEmployeeId: String(employee.id),
      pickupEmployeeName: employee.name,
      officeBranchId: String(employee.branch.id),
      officeBranchName: `${employee.branch.code} — ${employee.branch.name}`.trim(),
      routeId: "",
      routeCrewId: "",
      routeCrewName: "",
    }));
    setFormError(null);
  }

  function openAddRoute() {
    if (isDesktopTabs) {
      markPendingAdd(PICKUP_ROUTE_FORM_FEATURE);
      openFormTab({
        feature: PICKUP_ROUTE_FORM_FEATURE,
        baseHref: PICKUP_ROUTES_DIRECTORY_VARIANT.baseHref,
        mode: "add",
        label: t("routes.pickupRoutes.addTabLabel"),
        closeOnSave: true,
      });
      return;
    }
    setEntityError(null);
    setEntityDialog("route");
  }

  async function saveContainer(formValues: ContainerFormValues) {
    try {
      setEntityError(null);
      const saved = await createContainerMutation.mutateAsync(formValues);
      updateField("containerId", String(saved.id));
      setEntityDialog(null);
    } catch (error) {
      setEntityError(formatFormMutationError(error, t));
    }
  }

  async function saveEmployee(formValues: EmployeeFormValues) {
    try {
      setEntityError(null);
      const saved = await createEmployeeMutation.mutateAsync(formValues);
      applyCreatedEmployee(saved);
      setEntityDialog(null);
    } catch (error) {
      setEntityError(formatFormMutationError(error, t));
    }
  }

  function selectCreatedRoute(route?: ActiveRoute) {
    if (!route) {
      setEntityDialog(null);
      return;
    }
    commitValues((current) => ({
      ...current,
      pickupSource: "route",
      routeId: route.id,
      routeCrewId: "",
      routeCrewName: route.name,
      pickupEmployeeId: String(resolveDailyRouteSupervisor(route)?.id ?? ""),
      pickupEmployeeName: resolveDailyRouteSupervisor(route)?.name ?? "",
      officeBranchId: "",
      officeBranchName: "",
    }));
    setEntityDialog(null);
    setFormError(null);
  }

  async function loadLiveReceiver(pickupId: string, receiverId: string) {
    try {
      const liveReceiver = await ensureCustomerDetail(receiverId, { staleTime: 0 });
      commitValues((current) => {
        if (current.pickupId !== pickupId || current.receiverId !== receiverId) return current;
        return { ...current, receiverId: liveReceiver.id, receiver: liveReceiver };
      });
    } catch {
      // Keep the pickup snapshot if the live customer cannot be loaded.
    }
  }

  async function updatePickupReference(next: string) {
    const selectedOrder = findPickupOrder(next);
    const snapshotSender = selectedOrder?.sender ?? null;
    const senderId = snapshotSender?.id?.trim() ?? "";
    const receivers = getPickupReceivers(selectedOrder);
    const onlyReceiver = receivers.length === 1 ? receivers[0] : null;

    commitValues((current) => {
      const keepsReceiver = receivers.some((receiver) => receiver.id === current.receiverId);
      return {
        ...current,
        pickupId: next,
        ...(snapshotSender
          ? { senderId: snapshotSender.id, sender: snapshotSender }
          : {}),
        ...(onlyReceiver
          ? { receiverId: onlyReceiver.id, receiver: onlyReceiver }
          : receivers.length > 1 && !keepsReceiver
            ? { receiverId: "", receiver: null }
            : {}),
      };
    });
    setFormError(null);

    // Pickup auto-fills sender — skip sender and open the receiver choice next.
    window.setTimeout(() => {
      focusInvoiceWizardField(
        !senderId ? "senderId" : "receiverId",
      );
    }, 0);

    if (canViewCustomers && onlyReceiver) void loadLiveReceiver(next, onlyReceiver.id);

    if (!senderId || !canViewCustomers) return;

    try {
      // Pickup parties are a create-time address snapshot and can omit a later
      // Google verification. Load GET /customers/{id} — same as sender search.
      const liveSender = await ensureCustomerDetail(senderId, { staleTime: 0 });
      commitValues((current) => {
        if (current.pickupId !== next) return current;
        return { ...current, senderId: liveSender.id, sender: liveSender };
      });
    } catch {
      // Keep the pickup snapshot if the live customer cannot be loaded.
    }
  }

  function updatePickupReceiver(receiverId: string) {
    const receiver = pickupReceivers.find((entry) => entry.id === receiverId);
    if (!receiver) return;
    commitValues((current) => ({ ...current, receiverId: receiver.id, receiver }));
    setFormError(null);
  }

  function updateSender(_senderId: string, sender: Customer) {
    commitValues((current) => ({ ...current, senderId: sender.id, sender }));
    setFormError(null);
  }

  function clearSender() {
    commitValues((current) => ({ ...current, senderId: "", sender: null }));
    setFormError(null);
  }

  function updateReceiver(_receiverId: string, receiver: Customer) {
    commitValues((current) => ({ ...current, receiverId: receiver.id, receiver }));
    setFormError(null);
  }

  function openAddCustomer(side: PartySide) {
    const customerType = side === "receiver" ? CUSTOMER_TYPE_RECEIVER : CUSTOMER_TYPE_SENDER;
    markPendingPartyAdd(side, customerType);
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "add",
      customerType,
      label: t(side === "receiver" ? "invoices.form.partyActions.addReceiver" : "invoices.form.partyActions.addSender"),
    });
  }

  function openEditCustomer(side: PartySide, addressIndex?: number) {
    const current = side === "sender" ? values.sender : values.receiver;
    if (!current?.id) return;

    markPendingPartyEdit(side, current.id);
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "edit",
      entityId: current.id,
      customerType: side === "receiver" ? CUSTOMER_TYPE_RECEIVER : CUSTOMER_TYPE_SENDER,
      ...(addressIndex != null && addressIndex >= 0 ? { focusAddressIndex: addressIndex } : {}),
      label:
        side === "receiver"
          ? t("invoices.form.partyActions.editReceiver")
          : t("invoices.form.partyActions.editSender"),
    });
  }

  function primaryAddressContentIndex(customer: Customer): number {
    const content = customer.addresses.filter(coreAddressHasContent);
    const primaryIndex = content.findIndex((address) => address.isPrimary);
    return primaryIndex >= 0 ? primaryIndex : 0;
  }

  function openAddAddress(side: PartySide, customer: Customer) {
    if (!customer.id) return;
    setAddAddressTarget({ side, customer });
  }

  function handleAddressAdded(customer: Customer) {
    const target = addAddressTarget;
    setAddAddressTarget(null);
    if (!target) return;
    if (target.side === "sender") {
      updateSender(customer.id, customer);
      return;
    }
    updateReceiver(customer.id, customer);
  }

  const subtotal = useMemo(
    () => values.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0),
    [values.lineItems],
  );
  const discount = Number(values.discount) || 0;
  const amountPaid = Number(values.amountPaid) || 0;
  const surcharge = Math.max(0, Math.round(postedSurcharge * 100) / 100);
  const invoiceTotal = Math.round((subtotal + surcharge) * 100) / 100;
  const balance = computeInvoiceBalance(invoiceTotal, discount, amountPaid);
  const baselineSubtotal = useMemo(() => {
    if (quickEdit !== "lineItems" || !initialValues) return null;
    return initialValues.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0);
  }, [initialValues, quickEdit]);
  const baselineBalance = useMemo(() => {
    if (baselineSubtotal == null || !initialValues) return null;
    const baselineDiscount = Number(initialValues.discount) || 0;
    const baselinePaid = Number(initialValues.amountPaid) || 0;
    const baselineTotal = Math.round((baselineSubtotal + surcharge) * 100) / 100;
    return computeInvoiceBalance(baselineTotal, baselineDiscount, baselinePaid);
  }, [baselineSubtotal, initialValues, surcharge]);

  const unverifiedPartyMessage = t("invoices.wizard.validation.unverifiedSenderAddress");
  // Only senders use Google verification; receivers use a predetermined city list.
  const warnForUnverifiedParty =
    googleMapsConfigured &&
    Boolean(values.sender && customerHasUnverifiedPrimaryAddress(values.sender));

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (onContinue) {
      onContinue();
      return;
    }

    if (!values.sender) {
      const message = t("invoices.form.validation.senderRequired");
      setFormError(message);
      onFormErrorChange?.(message);
      return;
    }

    const result = await onSubmit(values);
    setFormError(result.error);
    onFormErrorChange?.(result.error);
    if (!result.error && !isEditing) {
      setValues(resetInvoiceFormForNextEntry(values));
    }
  }

  const errorMessage = formError ?? externalError;
  const responsibilityAction = useResponsibilityRequiredRecoveryAction(errorMessage);

  // Match ChoiceTiles: Supervisor / Daily route — not the longer pickup-specific labels.
  const pickupEmployeeFieldLabel = t("invoices.form.fields.pickupSourceSupervisor");
  const pickupRouteFieldLabel = t("invoices.form.fields.pickupSourceRoute");
  const pickupEmployeePlaceholder = t("invoices.form.placeholders.selectSupervisor");
  function renderField(
    label: string,
    htmlFor: string | undefined,
    required: boolean | undefined,
    control: React.ReactNode,
    fieldClassName?: string,
    action?: React.ReactNode,
  ) {
    if (isWizard) {
      return (
        <WizardField
          label={label}
          htmlFor={htmlFor}
          required={required}
          className={fieldClassName}
          action={action}
        >
          {control}
        </WizardField>
      );
    }

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={htmlFor}>
            {label}
            {required ? <span className="text-destructive"> *</span> : null}
          </Label>
          {action}
        </div>
        {control}
      </div>
    );
  }

  const pickupReferenceField = renderField(
    t("invoices.form.fields.pickupReference"),
    "pickupId",
    false,
    <SearchableSelect
      id="pickupId"
      requireSelectionInteraction
      value={values.pickupId}
      onValueChange={updatePickupReference}
      placeholder={t("invoices.form.placeholders.noPickupReference")}
      searchPlaceholder={t("invoices.form.placeholders.searchPickupReferences")}
      manualFiltering
      loading={pickupSearch.isFetching}
      onSearchChange={setPickupQuery}
      advanceFocusOnSelect={false}
      {...(isWizard ? wizardSelectFieldProps(values.pickupId) : {})}
      options={[
        ...(debouncedPickupQuery
          ? []
          : [{ value: "", label: t("invoices.form.placeholders.noPickupReference") }]),
        ...pickupSelectOptions,
      ]}
    />,
  );

  const invoiceNumberField = isEditing ? (
    renderField(
      t("invoices.form.fields.invoiceNumber"),
      "invoiceNumber",
      true,
      <Input
        id="invoiceNumber"
        value={values.invoiceNumber}
        onChange={(event) => updateField("invoiceNumber", event.target.value)}
        disabled={!canEditInvoiceNumberField}
        placeholder={t("invoices.form.placeholders.invoiceNumber")}
        required
      />,
    )
  ) : (
    renderField(
      t("invoices.form.fields.invoiceNumber"),
      values.autoGenerateNumber ? undefined : "invoiceNumber",
      false,
      <InvoiceNumberModeFields
        id="invoiceNumber"
        variant="segmented"
        compact
        compactChoices={isWizard}
        autoGenerate={Boolean(values.autoGenerateNumber)}
        invoiceNumber={values.invoiceNumber}
        generatedInvoiceNumber={initialValues?.generatedInvoiceNumber ?? values.generatedInvoiceNumber}
        canUseManualNumber={canUseManualNumber}
        onModeChange={(nextAutoGenerate) => {
          updateField("autoGenerateNumber", nextAutoGenerate);
          if (nextAutoGenerate) {
            updateField("invoiceNumber", "");
          }
        }}
        onInvoiceNumberChange={(next) => updateField("invoiceNumber", next)}
        inputProps={
          isWizard && !values.autoGenerateNumber
            ? {
                className: wizardSelectClassNameFor(values.invoiceNumber),
                onFocus: selectAllFieldTextOnFocus(values.invoiceNumber),
              }
            : undefined
        }
      />,
    )
  );

  const selectedRoute = pickupRoutes.find((route) => route.id === values.routeId);
  const supervisorLabel = values.pickupEmployeeName || resolveDailyRouteSupervisor(selectedRoute)?.name ||
    (values.pickupSource === "creator"
      ? responsibility.ownEmployee?.name || t("invoices.form.fields.pickupSourceCreator")
      : t("common.empty.dash"));
  const responsibilityChoice: "creator" | "supervisor" | "route" =
    values.pickupSource === "route"
      ? "route"
      : isInvoiceEmployeePickupSource(values.pickupSource)
        ? "supervisor"
        : "creator";
  const showSupervisorPicker = !responsibilityReadOnly && responsibility.canAssign && responsibilityChoice === "supervisor";
  const showRoutePicker = !responsibilityReadOnly && responsibilityChoice === "route";
  const canChooseRoute =
    responsibility.canAssign || pickupRoutes.length > 0;
  const responsibilityFields = responsibilityReadOnly ? (
    <>
      <ReadOnlyField label={t("invoices.form.fields.responsibleParty")}>
        {responsibilityChoice === "route"
          ? t("invoices.form.fields.pickupSourceRoute")
          : responsibilityChoice === "supervisor"
            ? t("invoices.form.fields.pickupSourceSupervisor")
            : t("invoices.form.fields.pickupSourceCreator")}
      </ReadOnlyField>
      {responsibilityChoice === "route" ? (
        <ReadOnlyField label={pickupRouteFieldLabel}>
          {selectedRoute?.name || values.routeCrewName || values.routeId || t("common.empty.dash")}
        </ReadOnlyField>
      ) : null}
      <ReadOnlyField label={pickupEmployeeFieldLabel}>{supervisorLabel}</ReadOnlyField>
    </>
  ) : (
    <>
      {renderField(
        t("invoices.form.fields.responsibleParty"),
        undefined,
        true,
        <div data-enter-navigation="field">
          <ChoiceTiles<"creator" | "supervisor" | "route">
            id="invoice-pickup-source"
            aria-label={t("invoices.form.fields.responsibleParty")}
            density={isWizard ? "compact" : "default"}
            className={isWizard ? "@lg:grid-cols-3" : "sm:grid-cols-3"}
            value={responsibilityChoice}
            onValueChange={updatePickupSource}
            options={[
              {
                value: "route" as const,
                label: t("invoices.form.fields.pickupSourceRoute"),
                icon: Route,
                iconClassName: "text-indigo-700",
                iconBackgroundClassName: "bg-indigo-50 dark:bg-muted",
                disabled: !canChooseRoute,
              },
              {
                value: "supervisor" as const,
                label: t("invoices.form.fields.pickupSourceSupervisor"),
                icon: UserRound,
                iconClassName: "text-blue-600",
                iconBackgroundClassName: "bg-blue-50 dark:bg-muted",
                disabled: !responsibility.canAssign,
              },
              {
                value: "creator" as const,
                label: t("invoices.form.fields.pickupSourceCreator"),
                icon: UserCheck,
                iconClassName: "text-emerald-700",
                iconBackgroundClassName: "bg-emerald-50 dark:bg-muted",
              },
            ].filter((option) =>
              option.value === "creator" ||
              option.value === "supervisor" && responsibility.canAssign ||
              option.value === "route" && canChooseRoute,
            )}
          />
        </div>,
      )}
      {showRoutePicker
        ? renderField(
            pickupRouteFieldLabel,
            "routeId",
            true,
            <SearchableSelect
              id="routeId"
              value={values.routeId}
              onValueChange={updatePickupRoute}
              placeholder={t("invoices.form.placeholders.selectPickupRoute")}
              searchPlaceholder={t("invoices.form.placeholders.searchPickupRoutes")}
              loading={pickupRoutesQuery.isFetching}
              required
              openOnNavigationFocus
              {...(isWizard ? wizardSelectFieldProps(values.routeId) : {})}
              options={[
                ...(values.routeId && !selectedRoute
                  ? [{ value: values.routeId, label: values.routeCrewName || values.routeId }]
                  : []),
                ...pickupRouteOptions,
              ]}
            />,
            undefined,
            <FieldEntityActions onAdd={openAddRoute} addIcon={Route} />,
          )
        : null}
      {showRoutePicker && values.routeId ? (
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-xs">
          <p className="text-sm font-semibold text-foreground">
            {t("invoices.form.fields.responsibleSupervisor")}
          </p>
          <p className="text-sm text-foreground">{supervisorLabel}</p>
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">
            {t("invoices.form.hints.routeSupervisorAccountability")}
          </p>
        </div>
      ) : null}
      {showSupervisorPicker
        ? renderField(
            pickupEmployeeFieldLabel,
            "pickupEmployeeId",
            true,
            <SearchableSelect
              id="pickupEmployeeId"
              value={values.pickupEmployeeId}
              onValueChange={updatePickupEmployee}
              placeholder={pickupEmployeePlaceholder}
              searchPlaceholder={t("invoices.form.placeholders.searchEmployees")}
              emptyMessage={t("invoices.form.placeholders.noEmployeesFound")}
              manualFiltering
              loading={pickupEmployeeSearch.isFetching || employeesQuery.isFetching}
              onSearchChange={setPickupEmployeeQuery}
              required
              openOnNavigationFocus
              {...(isWizard ? wizardSelectFieldProps(values.pickupEmployeeId) : {})}
              options={pickupEmployeeOptions}
            />,
            undefined,
            <FieldEntityActions onAdd={openAddEmployee} addIcon={UserPlus} />,
          )
        : null}
    </>
  );

  const paymentLocationField = showPaymentLocation
    ? renderField(
        t("invoices.form.fields.paymentLocation"),
        "paymentLocation",
        true,
        <SearchableSelect
          id="paymentLocation"
          value={paymentLocations.options.find((branch) =>
            branch.value === values.paymentLocation || branch.code === mapPaymentLocationToPaidRegion(values.paymentLocation),
          )?.value ?? values.paymentLocation}
          onValueChange={(next) => commitValues((current) => ({
            ...current,
            paymentLocation: next,
            paymentBranchName: paymentLocations.options.find((branch) => branch.value === next)?.label,
          }))}
          placeholder={t("invoices.form.placeholders.selectPaymentLocation")}
          searchPlaceholder={t("invoices.form.placeholders.searchPaymentLocations")}
          {...(isWizard ? wizardSelectFieldProps(values.paymentLocation) : {})}
          required
          loading={paymentLocations.isLoading}
          emptyMessage={paymentLocations.isError ? t("invoices.form.placeholders.paymentLocationsUnavailable") : undefined}
          options={paymentLocations.options}
        />,
      )
    : null;

  // Quick-edit details: Date + Container share a row; Payment location is full width so
  // long branch labels (e.g. "Embarque Tenares · NY") are not clipped in a 3-col squeeze.
  const quickEditDetailsLayout = quickEdit === "details";
  const detailsGridColumns = isWizard
    ? showPaymentLocation ? "@2xl:grid-cols-3" : "@lg:grid-cols-2"
    : quickEditDetailsLayout
      ? "sm:grid-cols-2"
      : showPaymentLocation
        ? "sm:grid-cols-3"
        : "sm:grid-cols-2";

  const detailsFields =
    quickEdit === "number" ? (
      <div className="grid min-w-0 grid-cols-1 gap-4">{invoiceNumberField}</div>
    ) : (
    <div className={cn("grid min-w-0 grid-cols-1 gap-4", isWizard && "gap-5")}>
      <div className={cn("grid min-w-0 gap-4", detailsGridColumns)}>
        {renderField(
          t("invoices.form.fields.date"),
          "date",
          true,
          <DateInput
            id="date"
            value={values.date}
            onChange={(event) => updateField("date", event.target.value)}
            {...(isWizard ? wizardInputFieldProps(values.date, "pl-9 md:pl-8") : {})}
            required
          />,
        )}
        {renderField(
          t("invoices.form.fields.container"),
          "containerId",
          true,
          <SearchableSelect
            id="containerId"
            value={values.containerId}
            onValueChange={(next) => updateField("containerId", next)}
            placeholder={t("invoices.form.placeholders.selectContainer")}
            searchPlaceholder={t("invoices.form.placeholders.searchContainers")}
            {...(isWizard ? wizardSelectFieldProps(values.containerId) : {})}
            required
            options={[
              { value: "", label: t("invoices.form.placeholders.selectContainer") },
              ...containers.map((container) => ({
                value: String(container.id),
                label: container.name,
              })),
            ]}
          />,
          undefined,
          <FieldEntityActions onAdd={openAddContainer} addIcon={ContainerIcon} />,
        )}
        {quickEditDetailsLayout ? null : paymentLocationField}
      </div>
      {quickEditDetailsLayout ? paymentLocationField : null}
      {showInvoiceNumberField ? invoiceNumberField : null}
      {responsibilityFields}
    </div>
  );

  const dash = t("common.empty.dash");
  const assignedContainer = containers.find((container) => String(container.id) === values.containerId);
  const assignedDetailsFields = (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-muted-foreground">{t("invoices.assigned.detailsHint")}</p>
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <div className={cn("grid min-w-0 gap-3", detailsGridColumns)}>
          <ReadOnlyField label={t("invoices.form.fields.date")}>
            {values.date ? formatInvoiceDate(values.date) : dash}
          </ReadOnlyField>
          <ReadOnlyField label={t("invoices.form.fields.container")}>
            {assignedContainer
              ? formatContainerLabel(assignedContainer)
              : values.containerId
                ? formatContainerIdLabel(values.containerId)
                : dash}
          </ReadOnlyField>
          {paymentLocationField}
        </div>
        {invoiceNumberField}
        {responsibilityFields}
      </div>
    </div>
  );

  const partyBoxClassName = cn(
    "space-y-2",
    isPhoneWizard ? "border-b border-border/70 px-1 pb-4" : "min-w-0 rounded-lg border border-border bg-muted/20 p-4",
  );

  const receiverField = canViewCustomers ? (
    <div className={partyBoxClassName}>
      <div className="flex items-center justify-between gap-2">
        {isWizard ? (
          <Label htmlFor="receiverId" className="text-sm font-medium">
            {t("invoices.form.fields.receiver")}
          </Label>
        ) : (
          <Label htmlFor="receiverId">{t("invoices.form.fields.receiver")}</Label>
        )}
        <PartyFieldActions
          hasSelection={Boolean(values.receiver)}
          onAdd={canCreateCustomers ? () => openAddCustomer("receiver") : undefined}
          onEdit={canEditReceiver ? () => openEditCustomer("receiver") : undefined}
        />
      </div>
      <CustomerPartySelect
        id="receiverId"
        partyType="receiver"
        value={values.receiverId}
        selectedCustomer={values.receiver}
        onValueChange={updateReceiver}
        onAddAddress={canEditReceiver ? (customer) => void openAddAddress("receiver", customer) : undefined}
        suggestedCustomers={pickupReceivers}
        suggestionsLabel={t("invoices.form.placeholders.pickupReceiverSuggestions")}
        onAddCustomer={canCreateCustomers ? () => openAddCustomer("receiver") : undefined}
        addCustomerLabel={t("invoices.form.partyActions.addReceiver")}
        placeholder={t(
          pickupReceivers.length > 1
            ? "invoices.form.placeholders.selectPickupReceiver"
            : "invoices.form.placeholders.noReceiver",
        )}
        pickerTitle={t("invoices.form.placeholders.selectReceiver")}
        searchPlaceholder={t("invoices.form.placeholders.selectReceiver")}
        showAddressLabels={false}
        triggerClassName={isWizard ? wizardSelectClassNameFor(values.receiverId) : undefined}
      />
      {values.receiver ? (
        <>
          <CustomerContactSummary customer={values.receiver} />
          {canEditReceiver ? (
            <UnverifiedAddressNotice
              customer={values.receiver}
              onUpdateAddress={() =>
                values.receiver
                  ? openEditCustomer("receiver", primaryAddressContentIndex(values.receiver))
                  : undefined
              }
            />
          ) : null}
        </>
      ) : null}
    </div>
  ) : (
    <div className={partyBoxClassName}>
      <p className="text-sm font-medium">{t("invoices.form.fields.receiver")}</p>
      {pickupReceivers.length > 1 ? (
        <div className="space-y-1">
          <Label htmlFor="pickupReceiverId" className="text-xs font-medium text-muted-foreground">
            {t("invoices.form.fields.pickupReceiver")}
          </Label>
          <SearchableSelect
            id="pickupReceiverId"
            value={pickupReceiverValue}
            onValueChange={updatePickupReceiver}
            placeholder={t("invoices.form.placeholders.selectPickupReceiver")}
            searchPlaceholder={t("invoices.form.placeholders.searchPickupReceivers")}
            {...(isWizard ? wizardSelectFieldProps(pickupReceiverValue) : {})}
            options={pickupReceiverOptions}
          />
        </div>
      ) : null}
      {values.receiver ? (
        <CustomerContactSummary customer={values.receiver} />
      ) : pickupReceivers.length <= 1 ? (
        <p className="text-sm text-muted-foreground">{t("invoices.form.placeholders.noReceiver")}</p>
      ) : null}
    </div>
  );

  const assignedPartiesFields = (
    <div className={cn("grid min-w-0", isPhoneWizard ? "gap-4" : "gap-4 @2xl:grid-cols-2")}>
      <div className={isPhoneWizard ? undefined : "@2xl:col-span-2"}>
        {pickupReferenceField}
      </div>
      <div className={partyBoxClassName}>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="senderId" className="text-sm font-medium">
            {t("invoices.form.fields.sender")}
            {isWizard ? null : <span className="text-destructive"> *</span>}
          </Label>
          <PartyFieldActions
            hasSelection={Boolean(values.sender)}
            onAdd={canCreateCustomers ? () => openAddCustomer("sender") : undefined}
          />
        </div>
        <CustomerPartySelect
          id="senderId"
          partyType="sender"
          value={values.senderId}
          selectedCustomer={values.sender}
          onValueChange={updateSender}
          onClear={clearSender}
          onAddCustomer={canCreateCustomers ? () => openAddCustomer("sender") : undefined}
          addCustomerLabel={t("invoices.form.partyActions.addSender")}
          placeholder={t("invoices.form.placeholders.selectSender")}
          required
          showAddressLabels={false}
          triggerClassName={isWizard ? wizardSelectClassNameFor(values.senderId) : undefined}
        />
        {values.sender ? <CustomerContactSummary customer={values.sender} /> : null}
      </div>
      {receiverField}
    </div>
  );

  const partiesFields = assignedMode ? assignedPartiesFields : (
    <div
      className={cn(
        "grid min-w-0",
        isPhoneWizard ? "gap-4" : "gap-4 @2xl:grid-cols-2",
      )}
    >
      {partyFocus === "both" ? (
        <div className={isPhoneWizard ? undefined : "@2xl:col-span-2"}>{pickupReferenceField}</div>
      ) : null}
      {partyFocus === "receiver" ? null : (
      <div
        className={cn(
          "space-y-2",
          isPhoneWizard ? "border-b border-border/70 px-1 pb-4" : "min-w-0 rounded-lg border border-border bg-muted/20 p-4",
          partyFocus === "sender" && !isPhoneWizard ? "@2xl:col-span-2" : null,
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="senderId" className={isWizard ? "text-sm font-medium" : undefined}>
            {t("invoices.form.fields.sender")}
            {isWizard ? null : <span className="text-destructive"> *</span>}
          </Label>
          <PartyFieldActions
            hasSelection={Boolean(values.sender)}
            onAdd={() => openAddCustomer("sender")}
            onEdit={() => openEditCustomer("sender")}
          />
        </div>
        <CustomerPartySelect
          id="senderId"
          partyType="sender"
          value={values.senderId}
          selectedCustomer={values.sender}
          onValueChange={updateSender}
          onClear={clearSender}
          onAddAddress={(customer) => void openAddAddress("sender", customer)}
          placeholder={t("invoices.form.placeholders.selectSender")}
          required
          showAddressLabels={false}
          triggerClassName={isWizard ? wizardSelectClassNameFor(values.senderId) : undefined}
        />
        {values.sender ? (
          <>
            <CustomerContactSummary customer={values.sender} />
            <UnverifiedAddressNotice
              customer={values.sender}
              onUpdateAddress={() =>
                values.sender ? openEditCustomer("sender", primaryAddressContentIndex(values.sender)) : undefined
              }
            />
          </>
        ) : null}
      </div>
      )}

      {partyFocus === "sender" ? null : receiverField}
    </div>
  );

  return (
    <>
      <form
        id={formId}
        onSubmit={handleSubmit}
        onKeyDown={handleEnterNavigation}
        className="flex min-h-0 flex-1 flex-col"
      >
        <FormBody
          workflow={!isPhoneWizard}
          className={
            isPhoneWizard
              ? "@container min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto bg-background px-4 py-4"
              : isWizard
              ? "min-w-0 flex-1 space-y-5 overflow-y-auto bg-muted/35 p-4 sm:p-6"
              : undefined
          }
        >
          {showDetailsSection ? (
            isPhoneWizard || quickEdit ? (
              <section className="min-w-0 space-y-5">
                {assignedMode ? assignedDetailsFields : detailsFields}
              </section>
            ) : (
              <FormSection
                variant="card"
                icon={Receipt}
                title={t("invoices.form.sections.invoiceDetails")}
                className="mx-auto max-w-5xl space-y-4 shadow-none"
              >
                {assignedMode ? assignedDetailsFields : detailsFields}
              </FormSection>
            )
          ) : null}

          {showPartiesSection ? (
            isPhoneWizard || quickEdit ? (
              <section className="min-w-0 space-y-4">
                {partiesFields}
              </section>
            ) : (
              <FormSection variant="card" icon={Users} title={t("invoices.form.sections.senderReceiver")} description={t("invoices.form.design.partiesHint")}>
                {partiesFields}
              </FormSection>
            )
          ) : null}

          {showLineItemsSection ? (
            isWizard ? (
              <>
                <div className={isPhoneWizard ? undefined : "min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm"}>
                  {!isPhoneWizard ? <p className="mb-4 text-sm leading-relaxed text-muted-foreground">{t("invoices.form.design.itemsHint")}</p> : null}
                  <InvoiceLineItemsEditor
                    lineItems={values.lineItems}
                    catalogItems={catalogItems}
                    appearance={isPhoneWizard ? "phoneWizard" : "wizard"}
                    onChange={(lineItems) => updateField("lineItems", lineItems)}
                    requestFocusKey={
                      focusFieldId === INVOICE_WIZARD_FIELDS.lineItems ? focusFieldKey : 0
                    }
                    requestEditLineItemId={requestEditLineItemId}
                  />
                </div>
              </>
            ) : quickEdit === "lineItems" ? (
              <section className="min-w-0 space-y-4">
                <InvoiceLineItemsEditor
                  lineItems={values.lineItems}
                  catalogItems={catalogItems}
                  compareSubtotal={baselineSubtotal}
                  onChange={(lineItems) => updateField("lineItems", lineItems)}
                />
                <div className="space-y-2 rounded-lg border bg-muted/20 p-4 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">
                      {t("invoices.quickEdit.lineItems.merchandise")}
                    </span>
                    <span className="font-medium tabular-nums">{formatInvoiceMoney(subtotal)}</span>
                  </div>
                  {surcharge > 0 ? (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        {t("invoices.view.payment.surcharge")}
                      </span>
                      <span className="font-medium tabular-nums">{formatInvoiceMoney(surcharge)}</span>
                    </div>
                  ) : null}
                  {discount > 0 ? (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        {t("invoices.form.totals.discount")}
                      </span>
                      <span className="font-medium tabular-nums">−{formatInvoiceMoney(discount)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">
                      {t("invoices.form.totals.paid")}
                    </span>
                    <span className="font-medium tabular-nums">−{formatInvoiceMoney(amountPaid)}</span>
                  </div>
                  {baselineBalance != null ? (
                    <div
                      className="space-y-2 border-t pt-2"
                      aria-live="polite"
                    >
                      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">
                            {t("invoices.quickEdit.lineItems.currentBalance")}
                          </p>
                          <p className="text-base font-semibold tabular-nums">
                            {formatInvoiceMoney(baselineBalance)}
                          </p>
                        </div>
                        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 space-y-1 text-right">
                          <p className="text-xs font-medium text-muted-foreground">
                            {t("invoices.quickEdit.lineItems.newBalance")}
                          </p>
                          <p
                            className={cn(
                              "text-base font-semibold tabular-nums",
                              balance < 0
                                ? "text-destructive"
                                : "text-emerald-700 dark:text-emerald-400",
                            )}
                          >
                            {formatInvoiceMoney(balance)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "flex justify-between gap-3 border-t pt-2 text-base font-semibold",
                        balance < 0 ? "text-destructive" : null,
                      )}
                    >
                      <span>{t("invoices.form.totals.balance")}</span>
                      <span className="tabular-nums">{formatInvoiceMoney(balance)}</span>
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <FormSection variant="card" description={t("invoices.form.design.itemsHint")} icon={ClipboardList} title={t("invoices.form.sections.description")}>
                <InvoiceLineItemsEditor
                  lineItems={values.lineItems}
                  catalogItems={catalogItems}
                  onChange={(lineItems) => updateField("lineItems", lineItems)}
                />
              </FormSection>
            )
          ) : null}

          {showTotalsSection ? (
          <FormSection variant="card" icon={Wallet} title={t("invoices.form.design.totals")}>
            <div className="space-y-2.5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="discount">{t("invoices.form.totals.discount")}</Label>
                <Input
                  id="discount"
                  type="number"
                  min={0}
                  step="0.01"
                  value={values.discount}
                  onFocus={selectFormFieldTextOnFocus}
                  onChange={(event) => updateField("discount", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="amountPaid">{t("invoices.form.totals.paid")}</Label>
                <Input id="amountPaid" value={formatInvoiceMoney(amountPaid)} readOnly className="bg-muted/40" />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border bg-background p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("invoices.form.totals.total")}</span>
                <span className="font-medium">{formatInvoiceMoney(subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("invoices.form.totals.discount")}</span>
                <span className="font-medium">−{formatInvoiceMoney(discount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("invoices.form.totals.paid")}</span>
                <span className="font-medium">−{formatInvoiceMoney(amountPaid)}</span>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-semibold">
                <span>{t("invoices.form.totals.balance")}</span>
                <span>{formatInvoiceMoney(balance)}</span>
              </div>
            </div>
            </div>
          </FormSection>
          ) : null}
        </FormBody>

        {showFooter ? (
        <FormFooter
          error={errorMessage}
          errorAction={responsibilityAction}
          warning={warnForUnverifiedParty ? unverifiedPartyMessage : null}
          submitLabel={submitLabel}
          onCancel={onCancel}
        />
        ) : null}
      </form>

      <Dialog open={entityDialog === "container"} onOpenChange={(open) => !open && setEntityDialog(null)}>
        <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-2xl", "z-[70]")}>
          <CompactActionDialogHeader icon={ContainerIcon} title={t("containers.form.addTitle")} />
          <ContainerForm
            key="new-container"
            initialValues={createEmptyContainerForm()}
            submitLabel={t("containers.actions.add")}
            isSubmitting={createContainerMutation.isPending}
            externalError={entityError}
            onSubmit={saveContainer}
            onCancel={() => setEntityDialog(null)}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog open={entityDialog === "employee"} onOpenChange={(open) => !open && setEntityDialog(null)}>
        <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-2xl", "z-[70]")}>
          <CompactActionDialogHeader icon={UserPlus} title={t("employees.form.addTitle")} />
          <EmployeeForm
            key="new-employee"
            initialValues={createEmptyEmployeeForm()}
            submitLabel={t("employees.actions.add")}
            isSubmitting={createEmployeeMutation.isPending}
            externalError={entityError}
            onSubmit={saveEmployee}
            onCancel={() => setEntityDialog(null)}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog open={entityDialog === "route"} onOpenChange={(open) => !open && setEntityDialog(null)}>
        <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-3xl", "z-[70]")}>
          <CompactActionDialogHeader
            icon={Route}
            title={t("routes.pickupRoutes.addTitle")}
            description={t("routes.pickupRoutes.addDescription")}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ActiveRouteSection
              key="new-pickup-route"
              variant={PICKUP_ROUTES_DIRECTORY_VARIANT}
              defaultDate={values.date.slice(0, 10) || undefined}
              onSaved={selectCreatedRoute}
              onCancel={() => setEntityDialog(null)}
            />
          </div>
        </CompactActionDialogContent>
      </Dialog>

      <CustomerAddAddressDialog
        customer={addAddressTarget?.customer ?? null}
        open={Boolean(addAddressTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setAddAddressTarget(null);
        }}
        onAddressAdded={handleAddressAdded}
      />
    </>
  );
}
