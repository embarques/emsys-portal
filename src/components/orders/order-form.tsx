"use client";

import { ArrowLeft, CalendarDays, ClipboardList, Loader2, Save, History, UserPlus, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";

import { ConfirmDeleteDialog } from "@/components/app-shell/confirm-delete-dialog";
import { FieldEntityActions } from "@/components/forms/field-entity-actions";
import { FormBody, FormFooterNoticeMessage, FormSection } from "@/components/forms/form-shell";
import { wizardInputFieldProps, wizardSelectClassNameFor } from "@/components/invoices/invoice-wizard-styles";

import { DateInput } from "@/components/ui/date-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SwitchField } from "@/components/ui/switch-field";
import { CustomerContactSummary } from "@/components/orders/customer-contact-summary";
import { CustomerAddAddressDialog } from "@/components/customers/customer-add-address-dialog";
import { CustomerPartySelect } from "@/components/customers/customer-party-select";
import { UnverifiedAddressNotice } from "@/components/addresses/unverified-address-notice";
import { useIsGoogleMapsConfigured } from "@/lib/company/hooks/use-current-company";
import { OrderCommentsEditor } from "@/components/orders/order-comments-editor";
import { SenderOrderHistorySection } from "@/components/orders/sender-order-history-section";

import { useApplyCustomerOnTabReturn } from "@/lib/customers/hooks/use-apply-customer-on-tab-return";

import { CUSTOMER_TYPE_RECEIVER, CUSTOMER_TYPE_SENDER, type Customer } from "@/lib/customers/types";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import {
  createEmptyOrderForm,
  customerHasUnverifiedAddressAtIndex,
  getCustomerContentAddresses,
  getInitialOrderPartyAddressIndex,
  isOrderPartyAddressChosen,
  rematchOrderPartyAddressIndex,
  resetOrderFormForNextEntry,
  resolveSelectedOrderPartyAddressIndex,
  withoutPaymentPurposeComments,
  type OrderFormSubmitResult,
  type OrderFormValues,
} from "@/lib/orders/types";
import {
  getAppointmentDetailsError,
  getAppointmentReceiversError,
  getCompleteAppointmentReceivers,
  getOtherReceiverCustomerIds,
  hasEmptyAppointmentReceiverTemplate,
  withTrailingEmptyAppointmentReceiver,
} from "@/lib/orders/utils/appointment-form-steps";
import { orderFormSchema } from "@/lib/orders/schemas/order-form.schema";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type OrderFormProps = {
  initialValues?: OrderFormValues;
  isEditing?: boolean;
  updatedAt?: string;
  submitLabel: string;
  isSubmitting?: boolean;
  onSubmit: (values: OrderFormValues) => OrderFormSubmitResult | Promise<OrderFormSubmitResult>;
  onFormErrorChange?: (error: string | null) => void;
  onCancel: () => void;
};

type PartySide = "sender" | "receiver";
type FormPhase = "details" | "receivers";
type AddAddressTarget = {
  side: PartySide;
  customer: Customer;
  receiverKey?: string;
};

function resolveAddedAddressIndex(
  previous: Pick<Customer, "addresses">,
  next: Pick<Customer, "addresses">,
): number {
  const previousIds = new Set(
    getCustomerContentAddresses(previous)
      .map((address) => address.id?.trim())
      .filter((id): id is string => Boolean(id)),
  );
  const nextAddresses = getCustomerContentAddresses(next);
  const addedIndex = nextAddresses.findIndex((address) => {
    const id = address.id?.trim();
    if (!id) return false;
    return !previousIds.has(id);
  });
  if (addedIndex >= 0) return addedIndex;
  return Math.max(nextAddresses.length - 1, 0);
}

function PartyFieldActions({
  hasSelection,
  onAdd,
  onEdit,
}: {
  hasSelection: boolean;
  onAdd: () => void;
  onEdit: () => void;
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

export function OrderForm({
  initialValues,
  isEditing = false,
  submitLabel,
  isSubmitting: isSubmittingProp = false,
  onSubmit,
  onFormErrorChange,
  onCancel,
}: OrderFormProps) {
  const { t } = useTranslation();
  const googleMapsConfigured = useIsGoogleMapsConfigured();
  const { openFormTab } = useWorkspaceTabs();

  const { control, reset, setValue, getValues } = useForm<OrderFormValues>({
    defaultValues: initialValues ?? createEmptyOrderForm(),
    resolver: zodResolver(orderFormSchema),
  });
  const values = useWatch({ control }) as OrderFormValues;

  // UI-only state (not part of form values)
  const [historySenderId, setHistorySenderId] = useState<string | null>(null);
  const showHistory = Boolean(values.sender && historySenderId === values.sender.id);
  const [formError, setFormError] = useState<string | null>(null);
  const [isLocalSubmitting, setIsLocalSubmitting] = useState(false);
  const [skipReceivers, setSkipReceivers] = useState(true);
  const [formPhase, setFormPhase] = useState<FormPhase>("details");
  const [receiverToFocus, setReceiverToFocus] = useState<string | null>(null);
  const [addAddressTarget, setAddAddressTarget] = useState<AddAddressTarget | null>(null);
  const [pendingDeleteReceiverKey, setPendingDeleteReceiverKey] = useState<string | null>(null);
  const receiverPanelRef = useRef<HTMLDivElement>(null);
  const addReceiverButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (receiverToFocus) {
      receiverPanelRef.current?.querySelector<HTMLElement>(`[id="receiver-${receiverToFocus}"]`)?.focus();
    }
  }, [receiverToFocus]);

  const handleEnterNavigation = useFormEnterNavigation();

  const { markPendingPartyEdit, markPendingPartyAdd } = useApplyCustomerOnTabReturn(
    (side, customer, { mode, previousCustomer, contextKey }) => {
      const addedAddressIndex =
        previousCustomer && customer.addresses.length > previousCustomer.addresses.length
          ? resolveAddedAddressIndex(previousCustomer, customer)
          : undefined;

      if (side === "sender") {
        const currentSender = getValues("sender");
        const currentSenderId = getValues("senderId");
        const currentId = currentSenderId?.trim() || currentSender?.id?.trim() || "";
        // Only skip when a different customer is already selected. An empty
        // sender (e.g. after a parent re-render reset) must still accept the
        // customer we just finished editing.
        if (mode === "edit" && currentId && currentId !== customer.id) return;

        clearPaymentCommentsIfSenderChanged(currentId, customer.id);
        setValue("senderId", customer.id);
        setValue("sender", customer);
        setValue(
          "senderAddressIndex",
          addedAddressIndex ??
            (mode === "edit"
              ? rematchOrderPartyAddressIndex(
                  currentSender,
                  getValues("senderAddressIndex"),
                  customer,
                )
              : getInitialOrderPartyAddressIndex(customer)),
        );
      } else {
        const currentReceivers = getValues("receivers");
        const nextReceivers = currentReceivers.map((row) => {
          if (row.key !== contextKey) return row;
          if (mode === "edit" && row.customer?.id && row.customer.id !== customer.id) return row;
          return {
            ...row,
            customer,
            addressIndex:
              addedAddressIndex ??
              (mode === "edit"
                ? rematchOrderPartyAddressIndex(row.customer, row.addressIndex, customer)
                : getInitialOrderPartyAddressIndex(customer)),
          };
        });
        setValue("receivers", withTrailingEmptyAppointmentReceiver(nextReceivers));
      }
      setFormError(null);
    },
  );

  const isSubmitting = isSubmittingProp || isLocalSubmitting;
  const showReceiversStep = formPhase === "receivers";

  useEffect(() => {
    reset(initialValues ?? createEmptyOrderForm());
    setHistorySenderId(null);
    setFormError(null);
    setReceiverToFocus(null);
    // Match add: skip the receivers step by default. Existing edit receivers stay
    // on the draft until the user opens that step and changes them.
    setSkipReceivers(true);
    setFormPhase("details");
  }, [initialValues, reset]);

  function updateField<K extends keyof OrderFormValues>(key: K, value: OrderFormValues[K]) {
    // setValue's conditional type for nested paths can't narrow generics; cast resolves it.
    setValue(key, value as never);
    setFormError(null);
  }

  /** Payment invoice notes belong to the previous sender — drop them on a real switch. */
  function clearPaymentCommentsIfSenderChanged(previousSenderId: string, nextSenderId: string) {
    const previousId = previousSenderId.trim();
    const nextId = nextSenderId.trim();
    if (!previousId || previousId === nextId) return;
    const comments = getValues("comments");
    const nextComments = withoutPaymentPurposeComments(comments);
    if (nextComments.length !== comments.length) {
      setValue("comments", nextComments);
    }
  }

  // The party dropdown reports the full customer plus, for a customer with multiple
  // addresses, the specific address the user pressed — mapped back to its index here.
  function updateSender(_senderId: string, sender: Customer, addressId?: string) {
    const previousSenderId = getValues("senderId")?.trim() || getValues("sender")?.id?.trim() || "";
    clearPaymentCommentsIfSenderChanged(previousSenderId, sender.id);
    setValue("senderId", sender.id);
    setValue("sender", sender);
    setValue("senderAddressIndex", resolveSelectedOrderPartyAddressIndex(sender, addressId));
    setFormError(null);
  }

  function clearSender() {
    const previousSenderId = getValues("senderId")?.trim() || getValues("sender")?.id?.trim() || "";
    clearPaymentCommentsIfSenderChanged(previousSenderId, "");
    setValue("senderId", "");
    setValue("sender", null);
    setValue("senderAddressIndex", 0);
    setFormError(null);
  }

  function addReceiver() {
    const key = crypto.randomUUID();
    setValue("receivers", [...getValues("receivers"), { key, customer: null, addressIndex: 0 }]);
    setReceiverToFocus(key);
    setFormError(null);
  }

  function removeReceiver(key: string) {
    setValue("receivers", getValues("receivers").filter((row) => row.key !== key));
    setFormError(null);
    addReceiverButtonRef.current?.focus();
  }

  function updateReceiver(key: string, receiver: Customer, addressId?: string) {
    const emptyKey = crypto.randomUUID();
    const currentReceivers = getValues("receivers");
    const nextReceivers = currentReceivers.map((row) =>
      row.key === key
        ? {
            ...row,
            customer: receiver,
            addressIndex: resolveSelectedOrderPartyAddressIndex(receiver, addressId),
          }
        : row,
    );
    if (hasEmptyAppointmentReceiverTemplate(nextReceivers)) {
      setValue("receivers", nextReceivers);
    } else {
      setValue("receivers", [...nextReceivers, { key: emptyKey, customer: null, addressIndex: 0 }]);
      setReceiverToFocus(emptyKey);
    }
    setFormError(null);
  }

  function openAddCustomer(side: PartySide, receiverKey?: string) {
    const isReceiver = side === "receiver";
    const partyCustomerType = isReceiver ? CUSTOMER_TYPE_RECEIVER : CUSTOMER_TYPE_SENDER;
    markPendingPartyAdd(side, partyCustomerType, receiverKey);
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "add",
      customerType: partyCustomerType,
      label: isReceiver
        ? t("orders.form.partyActions.addReceiver")
        : t("orders.form.partyActions.addSender"),
    });
  }

  function openEditCustomer(side: PartySide, addressIndex?: number, receiverKey?: string) {
    const current =
      side === "sender"
        ? values.sender
        : values.receivers.find((row) => row.key === receiverKey)?.customer;
    if (!current?.id) return;

    markPendingPartyEdit(side, current.id, undefined, receiverKey);
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "edit",
      entityId: current.id,
      customerType: side === "receiver" ? CUSTOMER_TYPE_RECEIVER : CUSTOMER_TYPE_SENDER,
      ...(addressIndex != null && addressIndex >= 0 ? { focusAddressIndex: addressIndex } : {}),
      label:
        side === "receiver"
          ? t("orders.form.partyActions.editReceiver")
          : t("orders.form.partyActions.editSender"),
    });
  }

  function openAddAddress(side: PartySide, customer: Customer, receiverKey?: string) {
    if (!customer.id) return;
    setAddAddressTarget({ side, customer, receiverKey });
  }

  function handleAddressAdded(customer: Customer, addressId?: string) {
    const target = addAddressTarget;
    setAddAddressTarget(null);
    if (!target) return;
    if (target.side === "sender") {
      updateSender(customer.id, customer, addressId);
      return;
    }
    if (target.receiverKey) {
      updateReceiver(target.receiverKey, customer, addressId);
    }
  }

  // Only senders use Google verification; receivers use a predetermined city list.
  const blockForUnverifiedParty =
    googleMapsConfigured &&
    Boolean(
      values.sender &&
        customerHasUnverifiedAddressAtIndex(values.sender, values.senderAddressIndex),
    );

  const detailsValidationKey = getAppointmentDetailsError(values, blockForUnverifiedParty);
  const receiversValidationKey = getAppointmentReceiversError(values);

  const blockReasonKey = showReceiversStep
    ? (detailsValidationKey ?? receiversValidationKey)
    : detailsValidationKey;

  const primaryLabel =
    formPhase === "details" && !skipReceivers
      ? t("orders.form.workflow.next")
      : submitLabel;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (isSubmitting) return;

    if (formPhase === "details" && !skipReceivers) {
      if (detailsValidationKey) {
        const message = t(detailsValidationKey);
        setFormError(message);
        onFormErrorChange?.(message);
        return;
      }
      setFormError(null);
      onFormErrorChange?.(null);
      setValue("receivers", withTrailingEmptyAppointmentReceiver(getValues("receivers")));
      setFormPhase("receivers");
      return;
    }

    if (blockReasonKey) {
      const message = t(blockReasonKey);
      setFormError(message);
      onFormErrorChange?.(message);
      return;
    }

    const currentValues = getValues();
    const submitValues = {
      ...currentValues,
      receivers:
        // Create: skipping clears receivers. Edit: keep existing unless the user
        // opened the receivers step and changed them.
        skipReceivers && !isEditing ? [] : getCompleteAppointmentReceivers(currentValues.receivers),
    };

    setIsLocalSubmitting(true);
    try {
      const result = await onSubmit(submitValues);
      onFormErrorChange?.(result.error);
      if (!result.error && !result.cancelled && !isEditing) {
        reset(resetOrderFormForNextEntry(getValues()));
        setHistorySenderId(null);
        setReceiverToFocus(null);
        setSkipReceivers(true);
        setFormPhase("details");
      }
    } finally {
      setIsLocalSubmitting(false);
    }
  }

  function renderReceiverList(fillHeight: boolean) {
    if (values.receivers.length === 0) {
      return (
        <p className="rounded-lg border border-dashed border-input px-3 py-6 text-center text-sm text-foreground/75">
          {t("orders.form.workflow.receiversEmpty")}
        </p>
      );
    }

    return (
      <div
        ref={receiverPanelRef}
        className={cn(
          "-m-1 min-h-0 space-y-3 overflow-y-auto p-1",
          fillHeight ? "max-h-[28rem] flex-1 @3xl:max-h-none @3xl:min-h-0" : "max-h-[28rem]",
        )}
      >
        {values.receivers.map((row, index) => (
          <div key={row.key} className="min-w-0 space-y-3 rounded-lg border border-border bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`receiver-${row.key}`}>
                {t("orders.form.fields.receiver")} {index + 1}
              </Label>
              <div className="flex items-center gap-1">
                <PartyFieldActions
                  hasSelection={Boolean(row.customer)}
                  onAdd={() => openAddCustomer("receiver", row.key)}
                  onEdit={() => openEditCustomer("receiver", undefined, row.key)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setPendingDeleteReceiverKey(row.key)}
                  aria-label={t("orders.form.partyActions.removeReceiver", { number: index + 1 })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
            <CustomerPartySelect
              id={`receiver-${row.key}`}
              triggerClassName={wizardSelectClassNameFor(row.customer?.id)}
              partyType="receiver"
              value={row.customer?.id ?? ""}
              selectedCustomer={row.customer}
              onValueChange={(_id, customer, addressId) => updateReceiver(row.key, customer, addressId)}
              onAddAddress={(customer) => openAddAddress("receiver", customer, row.key)}
              placeholder={t("orders.form.placeholders.selectReceiver")}
              pickerTitle={t("orders.form.placeholders.selectReceiver")}
              searchPlaceholder={t("orders.form.placeholders.selectReceiver")}
              showAddressLabels={false}
              excludedCustomerIds={getOtherReceiverCustomerIds(values.receivers, row.key)}
            />
            {row.customer && isOrderPartyAddressChosen(row.customer, row.addressIndex) ? (
              <CustomerContactSummary
                customer={row.customer}
                addressIndex={row.addressIndex}
                onAddressIndexChange={(index) => {
                  setValue(
                    "receivers",
                    getValues("receivers").map((receiver) =>
                      receiver.key === row.key ? { ...receiver, addressIndex: index } : receiver,
                    ),
                  );
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  function renderScheduleSection() {
    // Compact header row (title + date) so sender can use the rest of the column.
    return (
      <FormSection
        variant="card"
        icon={CalendarDays}
        title={`01 · ${t("orders.form.workflow.scheduleStep")}`}
        required
        className="shrink-0 space-y-0 p-3"
        action={(
          <div className="flex shrink-0 items-center justify-end">
            <Label htmlFor="date" className="sr-only">
              {t("orders.form.sections.pickupDate")}
            </Label>
            <DateInput
              id="date"
              fitContent
              {...wizardInputFieldProps(values.date, "h-9")}
              value={values.date}
              onChange={(event) => updateField("date", event.target.value)}
              required
            />
          </div>
        )}
      >
        {null}
      </FormSection>
    );
  }

  function renderSenderHistoryAction() {
    if (!values.sender) return null;
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setHistorySenderId(showHistory ? null : values.sender?.id ?? null)}
        aria-pressed={showHistory}
      >
        {showHistory ? <ArrowLeft className="size-4" /> : <History className="size-4" />}
        {t(showHistory ? "orders.history.backToDetails" : "orders.history.expand")}
      </Button>
    );
  }

  function renderSenderBody() {
    if (showHistory && values.sender) {
      return (
        <SenderOrderHistorySection
          sender={values.sender}
          currentOrderId={values.id > 0 ? String(values.id) : undefined}
          variant="embedded"
        />
      );
    }

    const hasSenderDetails =
      Boolean(values.sender) && isOrderPartyAddressChosen(values.sender, values.senderAddressIndex);

    return (
      <div className="min-w-0 space-y-3">
        <div className="min-w-0 space-y-3 rounded-lg border border-primary/20 bg-primary/[0.03] p-4">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="senderId" className="font-semibold">
              {t("orders.form.fields.sender")} <span className="text-destructive">*</span>
            </Label>
            <PartyFieldActions
              hasSelection={Boolean(values.sender)}
              onAdd={() => openAddCustomer("sender")}
              onEdit={() => openEditCustomer("sender")}
            />
          </div>
          <CustomerPartySelect
            id="senderId"
            triggerClassName={wizardSelectClassNameFor(values.senderId)}
            partyType="sender"
            value={values.senderId}
            selectedCustomer={values.sender}
            onValueChange={updateSender}
            onClear={clearSender}
            onAddAddress={(customer) => void openAddAddress("sender", customer)}
            placeholder={t("orders.form.placeholders.selectSender")}
            required
            showAddressLabels={false}
          />
        </div>
        {hasSenderDetails && values.sender ? (
          <div className="min-w-0 space-y-2">
            <CustomerContactSummary
              customer={values.sender}
              addressIndex={values.senderAddressIndex}
              detailed
              missingPhoneLabel={t("orders.form.workflow.senderMissingPhone")}
              missingAddressLabel={t("orders.form.workflow.senderMissingAddress")}
              onAddressIndexChange={(index) => {
                setValue("senderAddressIndex", index);
              }}
            />
            <UnverifiedAddressNotice
              customer={values.sender}
              addressIndex={values.senderAddressIndex}
              onUpdateAddress={() => openEditCustomer("sender", values.senderAddressIndex)}
            />
          </div>
        ) : null}
      </div>
    );
  }

  function renderSenderSection(fill: boolean) {
    return (
      <FormSection
        variant="card"
        fill={fill}
        icon={showHistory ? History : Users}
        title={
          showHistory
            ? t("orders.history.sectionTitle")
            : `02 · ${t("orders.form.workflow.senderStep")}`
        }
        className={cn(fill ? "@3xl:min-h-0 @3xl:flex-1" : "shrink-0", "[&>div:first-child]:flex-wrap")}
        action={renderSenderHistoryAction()}
      >
        {renderSenderBody()}
      </FormSection>
    );
  }

  return (
    <>
      <form onSubmit={handleSubmit} onKeyDown={handleEnterNavigation} className="flex min-h-0 flex-1 flex-col">
        <FormBody
          isBusy={isSubmitting}
          className="@container min-h-0 min-w-0 space-y-5 overflow-x-hidden bg-background p-4 py-5 md:bg-muted/35 md:p-6"
        >
          <fieldset disabled={isSubmitting} className="min-w-0 @3xl:h-full">
            {showReceiversStep ? (
              <FormSection
                variant="card"
                fill
                icon={Users}
                title={`03 · ${t("orders.form.workflow.receiverStep")}`}
                description={t("orders.form.workflow.receiversStepHint")}
                className="@3xl:min-h-0 @3xl:h-full @3xl:self-stretch"
                action={(
                  <Button
                    ref={addReceiverButtonRef}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addReceiver}
                  >
                    <UserPlus className="size-4" />
                    {t("orders.form.partyActions.addReceiver")}
                  </Button>
                )}
              >
                {renderReceiverList(true)}
              </FormSection>
            ) : (
              <div className="grid items-start gap-5 @3xl:h-full @3xl:grid-cols-2 @3xl:grid-rows-[minmax(0,1fr)]">
                <div className="flex min-h-0 min-w-0 flex-col gap-3 @3xl:h-full @3xl:self-stretch @3xl:overflow-y-auto">
                  {renderScheduleSection()}
                  {renderSenderSection(showHistory)}
                  <SwitchField
                    id="skip-receivers"
                    className="shrink-0"
                    label={t("orders.form.workflow.skipReceivers")}
                    description={t("orders.form.workflow.skipReceiversHint")}
                    checked={skipReceivers}
                    onCheckedChange={(checked) => {
                      setSkipReceivers(checked);
                      setFormError(null);
                    }}
                  />
                </div>

                <FormSection
                  variant="card"
                  fill
                  icon={ClipboardList}
                  title={`04 · ${t("orders.form.workflow.purposeStep")}`}
                  required
                  className="@3xl:min-h-0 @3xl:self-stretch"
                >
                  <OrderCommentsEditor
                    quickEntry
                    comments={values.comments}
                    onChange={(comments) => updateField("comments", comments)}
                    listClassName="max-h-[28rem] @3xl:max-h-none @3xl:min-h-40 @3xl:flex-1"
                    senderId={values.sender?.id || values.senderId}
                    senderName={values.sender?.name}
                  />
                </FormSection>
              </div>
            )}
          </fieldset>
        </FormBody>

        <div className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-5 md:pb-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 md:flex-1">
              {formError ? (
                <FormFooterNoticeMessage tone="warning" message={formError} />
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2 md:flex md:shrink-0 md:items-center">
              {showReceiversStep ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={() => {
                    setFormPhase("details");
                    setFormError(null);
                  }}
                  className="h-12 rounded-xl px-4 text-base md:h-9 md:rounded-md md:text-sm"
                >
                  <ArrowLeft className="size-4" />
                  {t("orders.form.workflow.backToDetails")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={onCancel}
                  className="h-12 rounded-xl px-4 text-base md:h-9 md:rounded-md md:text-sm"
                >
                  {t("common.actions.cancel")}
                </Button>
              )}
              <Button
                data-wizard-primary
                type="submit"
                disabled={isSubmitting}
                className="h-12 rounded-xl px-4 text-base md:h-9 md:rounded-md md:text-sm"
              >
                {isSubmitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : formPhase === "details" && !skipReceivers ? null : (
                  <Save className="size-4" />
                )}
                {isSubmitting ? t("common.actions.saving") : primaryLabel}
              </Button>
            </div>
          </div>
        </div>
      </form>

      <CustomerAddAddressDialog
        customer={addAddressTarget?.customer ?? null}
        open={Boolean(addAddressTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setAddAddressTarget(null);
        }}
        onAddressAdded={handleAddressAdded}
      />
      <ConfirmDeleteDialog
        open={pendingDeleteReceiverKey !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteReceiverKey(null);
        }}
        title={t("common.dialogs.confirmRemoveTitle", { item: t("common.dialogs.items.receiver") })}
        description={t("common.dialogs.confirmRemoveDescription", { item: t("common.dialogs.items.receiver") })}
        onConfirm={() => {
          if (!pendingDeleteReceiverKey) return;
          removeReceiver(pendingDeleteReceiverKey);
          setPendingDeleteReceiverKey(null);
        }}
      />
    </>
  );
}
